import { describe, expect, it } from "vitest";
import {
  addLanguage,
  applyRecommendedElevenLabsVoices,
  availableCatalogLanguages,
  canRemoveLanguage,
  ELEVENLABS_CATALOG_VOICES,
  ELEVENLABS_MODEL_OPTIONS,
  includeSavedOption,
  mergeHostedLanguagePresets,
  missingDefaultProviderVoice,
  partitionVoicesByLanguage,
  removeLanguage,
  type LanguageCatalogItem,
  type VoiceLanguage,
} from "@/lib/voice-languages";

const catalog: LanguageCatalogItem[] = [
  { code: "en", name: "English", script: "latin" },
  { code: "zh", name: "Mandarin Chinese", script: "han" },
  { code: "ja", name: "Japanese", script: "other" },
];

describe("voice-languages helpers", () => {
  it("adds a catalog language once and filters it from available options", () => {
    const initial: VoiceLanguage[] = [
      { code: "en", name: "English", voice: "af_heart", elevenLabsVoice: "" },
    ];
    expect(availableCatalogLanguages(initial, catalog).map((c) => c.code)).toEqual(["zh", "ja"]);

    const added = addLanguage(initial, catalog, "ja");
    expect(added.map((l) => l.code)).toEqual(["en", "ja"]);
    expect(availableCatalogLanguages(added, catalog).map((c) => c.code)).toEqual(["zh"]);

    // Duplicate add is a no-op
    expect(addLanguage(added, catalog, "ja")).toEqual(added);
  });

  it("imports hosted voices and greetings while preserving local provider voices", () => {
    const initial: VoiceLanguage[] = [
      {
        code: "en",
        name: "English",
        voice: "af_heart",
        elevenLabsVoice: "saved-en",
        greeting: "Hello",
      },
      {
        code: "zh",
        name: "Mandarin Chinese",
        voice: "zf_xiaoxiao",
        elevenLabsVoice: "saved-zh",
        greeting: "你好",
      },
    ];

    const result = mergeHostedLanguagePresets(initial, catalog, [
      { code: " ja ", elevenLabsVoice: " voice-ja ", greeting: " こんにちは " },
      { code: "zh", elevenLabsVoice: "remote-zh", greeting: "你好，远程" },
      { code: "en" },
      { code: "JA", elevenLabsVoice: "duplicate-ja" },
      { code: "fr" },
      { code: "fr" },
      { code: "" },
    ]);

    expect(result.languages).toEqual([
      initial[0],
      { ...initial[1], elevenLabsVoice: "remote-zh", greeting: "你好，远程" },
      {
        code: "ja",
        name: "Japanese",
        voice: "",
        elevenLabsVoice: "voice-ja",
        greeting: "こんにちは",
      },
    ]);
    expect(result.addedCodes).toEqual(["ja"]);
    expect(result.updatedVoiceCodes).toEqual(["zh"]);
    expect(result.updatedGreetingCodes).toEqual(["zh"]);
    expect(result.unsupportedCodes).toEqual(["fr"]);
    expect(initial).toHaveLength(2);
  });

  it("prevents removing the default language while allowing non-default removal", () => {
    const list: VoiceLanguage[] = [
      { code: "en", name: "English", voice: "af_heart", elevenLabsVoice: "" },
      { code: "zh", name: "Mandarin Chinese", voice: "zf_xiaoxiao", elevenLabsVoice: "" },
    ];
    expect(canRemoveLanguage("en", "en")).toBe(false);
    expect(canRemoveLanguage("zh", "en")).toBe(true);

    expect(removeLanguage(list, "en", "en")).toEqual(list);
    expect(removeLanguage(list, "en", "zh").map((l) => l.code)).toEqual(["en"]);
  });

  it("partitions Kokoro voices by the language-specific recommendation prefixes", () => {
    const voices = ["af_heart", "bf_emma", "zf_xiaoxiao", "jf_alpha", "ef_dora"];

    expect(partitionVoicesByLanguage(voices, "zh")).toEqual({
      recommended: ["zf_xiaoxiao"],
      others: ["af_heart", "bf_emma", "jf_alpha", "ef_dora"],
    });
    expect(partitionVoicesByLanguage(voices, "en")).toEqual({
      recommended: ["af_heart", "bf_emma"],
      others: ["zf_xiaoxiao", "jf_alpha", "ef_dora"],
    });
    expect(partitionVoicesByLanguage(voices, "yue").recommended).toEqual([]);
    expect(partitionVoicesByLanguage(voices, "ms").recommended).toEqual([]);
  });

  it("preserves previously saved custom values in selector options", () => {
    expect(includeSavedOption(["af_heart"], "custom_voice")).toEqual([
      "af_heart",
      "custom_voice",
    ]);
    expect(includeSavedOption(["Systran/faster-whisper-small"], "custom-model")).toEqual([
      "Systran/faster-whisper-small",
      "custom-model",
    ]);
    expect(includeSavedOption(["af_heart"], "af_heart")).toEqual(["af_heart"]);
  });

  it("identifies a missing voice for the active provider's default language", () => {
    const languages: VoiceLanguage[] = [
      {
        code: "en",
        name: "English",
        voice: "af_heart",
        elevenLabsVoice: "",
      },
      {
        code: "zh",
        name: "Mandarin Chinese",
        voice: "",
        elevenLabsVoice: "voice-zh",
      },
    ];

    expect(missingDefaultProviderVoice(languages, "en", "local")).toBeUndefined();
    expect(missingDefaultProviderVoice(languages, "en", "elevenlabs")).toEqual(
      languages[0]
    );
    expect(missingDefaultProviderVoice(languages, "zh", "elevenlabs")).toBeUndefined();
  });

  it("auto-assigns matching ElevenLabs voices without overwriting saved choices", () => {
    const languages: VoiceLanguage[] = [
      {
        code: "en",
        name: "English",
        voice: "af_heart",
        elevenLabsVoice: "",
      },
      {
        code: "zh",
        name: "Mandarin Chinese",
        voice: "zf_xiaoxiao",
        elevenLabsVoice: "saved-zh-voice",
      },
      {
        code: "yue",
        name: "Cantonese",
        voice: "",
        elevenLabsVoice: "",
      },
    ];

    expect(
      applyRecommendedElevenLabsVoices(languages, [
        { id: "zh-default", name: "Kevin Tu", language: "zh" },
        { id: "en-default", name: "Bella", language: "en" },
      ])
    ).toEqual([
      { ...languages[0], elevenLabsVoice: "en-default" },
      languages[1],
      languages[2],
    ]);
  });

  it("provides catalog defaults before an ElevenLabs key is saved", () => {
    const assigned = applyRecommendedElevenLabsVoices(
      [
        { code: "en", name: "English", voice: "af_heart", elevenLabsVoice: "" },
        { code: "zh", name: "Mandarin Chinese", voice: "", elevenLabsVoice: "" },
        { code: "ms", name: "Malay", voice: "", elevenLabsVoice: "" },
      ],
      ELEVENLABS_CATALOG_VOICES
    );

    expect(assigned.find((language) => language.code === "en")?.elevenLabsVoice).toBe(
      "hpp4J3VqNfWAUOO0d1Us"
    );
    expect(assigned.find((language) => language.code === "zh")?.elevenLabsVoice).toBe(
      "BrbEfHMQu0fyclQR7lfh"
    );
    expect(assigned.find((language) => language.code === "ms")?.elevenLabsVoice).toBe("");
    expect(ELEVENLABS_MODEL_OPTIONS.some((model) => model.id === "eleven_flash_v2_5")).toBe(
      true
    );
  });
});
