package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"

	"aegis-voice/server/internal/agent"
)

type hostedLanguagePresetExpectation struct {
	FirstMessage string
	VoiceID      string
}

type hostedLanguageExpectation struct {
	PrimaryFirstMessage string
	PrimaryVoiceID      string
	Presets             map[string]hostedLanguagePresetExpectation
}

type hostedLanguagePresetInfo struct {
	Code            string `json:"code"`
	ElevenLabsVoice string `json:"elevenLabsVoice,omitempty"`
	Greeting        string `json:"greeting,omitempty"`
}

func hostedLanguagePresetInfos(hosted *hostedAgent) []hostedLanguagePresetInfo {
	if hosted == nil || hosted.Conversation == nil {
		return nil
	}
	presets := make([]hostedLanguagePresetInfo, 0, len(hosted.Conversation.LanguagePresets))
	for code, raw := range hosted.Conversation.LanguagePresets {
		info := hostedLanguagePresetInfo{Code: code}
		preset, err := decodeJSONObject(raw)
		if err == nil {
			overrides, err := decodeJSONObject(preset["overrides"])
			if err == nil {
				agentOverrides, err := decodeJSONObject(overrides["agent"])
				if err == nil {
					_ = json.Unmarshal(agentOverrides["first_message"], &info.Greeting)
					info.Greeting = strings.TrimSpace(info.Greeting)
				}
				tts, err := decodeJSONObject(overrides["tts"])
				if err == nil {
					_ = json.Unmarshal(tts["voice_id"], &info.ElevenLabsVoice)
					info.ElevenLabsVoice = strings.TrimSpace(info.ElevenLabsVoice)
				}
			}
		}
		presets = append(presets, info)
	}
	if hosted.Conversation.Agent != nil {
		code := strings.TrimSpace(hosted.Conversation.Agent.Language)
		if code != "" {
			greeting := strings.TrimSpace(hosted.Conversation.Agent.FirstMessage)
			tts, err := decodeJSONObject(hosted.Conversation.TTS)
			voiceID := ""
			if err == nil {
				_ = json.Unmarshal(tts["voice_id"], &voiceID)
				voiceID = strings.TrimSpace(voiceID)
			}
			matchedPrimaryLanguage := false
			for i := range presets {
				if !strings.EqualFold(strings.TrimSpace(presets[i].Code), code) {
					continue
				}
				matchedPrimaryLanguage = true
				if greeting != "" {
					presets[i].Greeting = greeting
				}
				if presets[i].ElevenLabsVoice == "" {
					presets[i].ElevenLabsVoice = voiceID
				}
				break
			}
			if !matchedPrimaryLanguage {
				presets = append(presets, hostedLanguagePresetInfo{
					Code:            code,
					ElevenLabsVoice: voiceID,
					Greeting:        greeting,
				})
			}
		}
	}
	sort.Slice(presets, func(i, j int) bool {
		left, right := strings.ToLower(presets[i].Code), strings.ToLower(presets[j].Code)
		if left == right {
			return presets[i].Code < presets[j].Code
		}
		return left < right
	})
	return presets
}

func compileHostedLanguagePatch(
	hosted *hostedAgent,
	settings agent.VoiceLanguageSettings,
) (map[string]any, hostedLanguageExpectation, error) {
	agentPatch := make(map[string]any)
	patch := map[string]any{"agent": agentPatch}
	expectation := hostedLanguageExpectation{Presets: make(map[string]hostedLanguagePresetExpectation)}
	if hosted == nil || hosted.Conversation == nil || hosted.Conversation.Agent == nil {
		return nil, expectation, errors.New("Hosted language configuration is unavailable.")
	}
	defaultLanguage, ok := settings.Find(settings.DefaultCode)
	if !ok {
		return nil, expectation, errors.New("Hosted default language is unsupported.")
	}
	english, _ := settings.Find("en")
	defaultGreeting := strings.TrimSpace(defaultLanguage.Greeting)
	if defaultGreeting == "" {
		defaultGreeting = strings.TrimSpace(english.Greeting)
	}
	englishGreeting := strings.TrimSpace(english.Greeting)
	defaultVoice := strings.TrimSpace(defaultLanguage.ElevenLabsVoice)
	primaryLanguage := strings.ToLower(strings.TrimSpace(hosted.Conversation.Agent.Language))
	if primaryLanguage == "" {
		for _, language := range settings.Languages {
			if strings.TrimSpace(language.ElevenLabsVoice) != "" || strings.TrimSpace(language.Greeting) != "" {
				return nil, expectation, errors.New("Hosted agent does not identify its primary language.")
			}
		}
		return patch, expectation, nil
	}
	if defaultGreeting != "" {
		agentPatch["first_message"] = defaultGreeting
		expectation.PrimaryFirstMessage = defaultGreeting
	}
	updatedPresets := make(map[string]json.RawMessage, len(hosted.Conversation.LanguagePresets))
	for presetCode, preset := range hosted.Conversation.LanguagePresets {
		updatedPresets[presetCode] = preset
	}
	presetExpectations := make(map[string]hostedLanguagePresetExpectation)

	for _, language := range settings.Languages {
		code := strings.ToLower(strings.TrimSpace(language.Code))
		voiceID := strings.TrimSpace(language.ElevenLabsVoice)
		if voiceID == "" {
			voiceID = defaultVoice
		}
		greeting := strings.TrimSpace(language.Greeting)
		if greeting == "" {
			greeting = englishGreeting
		}

		if code == primaryLanguage {
			if voiceID != "" {
				patch["tts"] = map[string]string{"voice_id": voiceID}
				expectation.PrimaryVoiceID = voiceID
			}
			if presetCode, exists := findHostedLanguagePreset(hosted.Conversation.LanguagePresets, code); exists &&
				(voiceID != "" || greeting != "") {
				updated, err := mergeHostedLanguagePreset(
					hosted.Conversation.LanguagePresets[presetCode],
					greeting,
					voiceID,
				)
				if err != nil {
					return nil, expectation, err
				}
				updatedPresets[presetCode] = updated
				presetExpectations[presetCode] = hostedLanguagePresetExpectation{
					FirstMessage: greeting,
					VoiceID:      voiceID,
				}
			}
			continue
		}
		if voiceID == "" && greeting == "" {
			continue
		}
		presetCode, exists := findHostedLanguagePreset(hosted.Conversation.LanguagePresets, code)
		if !exists {
			return nil, expectation, fmt.Errorf("Configure the hosted agent's %q language preset before assigning its voice or greeting.", code)
		}
		updated, err := mergeHostedLanguagePreset(hosted.Conversation.LanguagePresets[presetCode], greeting, voiceID)
		if err != nil {
			return nil, expectation, err
		}
		updatedPresets[presetCode] = updated
		presetExpectations[presetCode] = hostedLanguagePresetExpectation{
			FirstMessage: greeting,
			VoiceID:      voiceID,
		}
	}
	if len(presetExpectations) > 0 {
		patch["language_presets"] = updatedPresets
		expectation.Presets = presetExpectations
	}
	return patch, expectation, nil
}

func findHostedLanguagePreset(presets map[string]json.RawMessage, code string) (string, bool) {
	for presetCode := range presets {
		if strings.EqualFold(strings.TrimSpace(presetCode), code) {
			return presetCode, true
		}
	}
	return "", false
}

func mergeHostedLanguagePreset(raw json.RawMessage, greeting, voiceID string) (json.RawMessage, error) {
	preset, err := decodeJSONObject(raw)
	if err != nil {
		return nil, errors.New("Hosted language preset is invalid.")
	}
	overrides, err := decodeJSONObject(preset["overrides"])
	if err != nil {
		return nil, errors.New("Hosted language preset overrides are invalid.")
	}
	if greeting != "" {
		agentOverrides, err := decodeJSONObject(overrides["agent"])
		if err != nil {
			return nil, errors.New("Hosted language greeting settings are invalid.")
		}
		value, err := json.Marshal(greeting)
		if err != nil {
			return nil, errors.New("Could not prepare hosted language greeting.")
		}
		agentOverrides["first_message"] = value
		encoded, err := json.Marshal(agentOverrides)
		if err != nil {
			return nil, errors.New("Could not prepare hosted language greeting.")
		}
		overrides["agent"] = encoded
	}
	if voiceID != "" {
		ttsOverrides, err := decodeJSONObject(overrides["tts"])
		if err != nil {
			return nil, errors.New("Hosted language voice settings are invalid.")
		}
		value, err := json.Marshal(voiceID)
		if err != nil {
			return nil, errors.New("Could not prepare hosted language voice.")
		}
		ttsOverrides["voice_id"] = value
		encoded, err := json.Marshal(ttsOverrides)
		if err != nil {
			return nil, errors.New("Could not prepare hosted language voice.")
		}
		overrides["tts"] = encoded
	}
	encodedOverrides, err := json.Marshal(overrides)
	if err != nil {
		return nil, errors.New("Could not prepare hosted language overrides.")
	}
	preset["overrides"] = encodedOverrides
	encodedPreset, err := json.Marshal(preset)
	if err != nil {
		return nil, errors.New("Could not prepare hosted language preset.")
	}
	return encodedPreset, nil
}

func decodeJSONObject(raw json.RawMessage) (map[string]json.RawMessage, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return make(map[string]json.RawMessage), nil
	}
	var object map[string]json.RawMessage
	if err := json.Unmarshal(raw, &object); err != nil || object == nil {
		return nil, errors.New("invalid object")
	}
	return object, nil
}

func verifyHostedLanguageSettings(hosted *hostedAgent, expected hostedLanguageExpectation) error {
	if hosted == nil || hosted.Conversation == nil || hosted.Conversation.Agent == nil {
		return errors.New("Hosted language settings could not be verified.")
	}
	if expected.PrimaryFirstMessage != "" &&
		hosted.Conversation.Agent.FirstMessage != expected.PrimaryFirstMessage {
		return errors.New("Hosted default-language greeting could not be verified.")
	}
	if expected.PrimaryVoiceID != "" {
		tts, err := decodeJSONObject(hosted.Conversation.TTS)
		if err != nil {
			return errors.New("Hosted default-language voice settings could not be verified.")
		}
		var voiceID string
		if err := json.Unmarshal(tts["voice_id"], &voiceID); err != nil || voiceID != expected.PrimaryVoiceID {
			return errors.New("Hosted default-language voice could not be verified.")
		}
	}
	for presetCode, presetExpected := range expected.Presets {
		raw, ok := hosted.Conversation.LanguagePresets[presetCode]
		if !ok {
			return errors.New("Hosted language preset could not be verified.")
		}
		preset, err := decodeJSONObject(raw)
		if err != nil {
			return errors.New("Hosted language preset could not be verified.")
		}
		overrides, err := decodeJSONObject(preset["overrides"])
		if err != nil {
			return errors.New("Hosted language preset could not be verified.")
		}
		if presetExpected.FirstMessage != "" {
			agentOverrides, err := decodeJSONObject(overrides["agent"])
			if err != nil {
				return errors.New("Hosted language greeting could not be verified.")
			}
			var greeting string
			if err := json.Unmarshal(agentOverrides["first_message"], &greeting); err != nil || greeting != presetExpected.FirstMessage {
				return errors.New("Hosted language greeting could not be verified.")
			}
		}
		if presetExpected.VoiceID != "" {
			ttsOverrides, err := decodeJSONObject(overrides["tts"])
			if err != nil {
				return errors.New("Hosted language voice could not be verified.")
			}
			var voiceID string
			if err := json.Unmarshal(ttsOverrides["voice_id"], &voiceID); err != nil || voiceID != presetExpected.VoiceID {
				return errors.New("Hosted language voice could not be verified.")
			}
		}
	}
	return nil
}
