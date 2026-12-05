// Neither package ships types for the versions used. Only what the renderer calls is declared.
declare module 'pdfmake' {
  const pdfmake: {
    setFonts(fonts: Record<string, Record<'normal' | 'bold' | 'italics' | 'bolditalics', string>>): void;
    setUrlAccessPolicy(policy: (url: string) => boolean): void;
    setLocalAccessPolicy(policy: (file: string) => boolean): void;
    createPdf(definition: unknown): { getBuffer(): Promise<Uint8Array> };
  };
  export default pdfmake;
}
declare module 'fontkit' {
  export function openSync(file: string): { unitsPerEm: number; ascent: number; descent: number; lineGap: number; hasGlyphForCodePoint(code: number): boolean; glyphForCodePoint(code: number): { advanceWidth: number } };
}
