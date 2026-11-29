// The names a build's outputs have. The compiler saves them; the coordinator
// lists them in the build's manifest.
const outputName = (mainFile: string) =>
  mainFile
    .split("/")
    .at(-1)!
    .replace(/\.tex$/, "");
export const pdfPath = (mainFile: string) => `${outputName(mainFile)}.pdf`;
export const logPath = (mainFile: string) => `${outputName(mainFile)}.log`;
