import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "My Voice — Multimodal AI Assistant",
  description: "Your personal voice and vision AI assistant, securely grounded with RAG.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
