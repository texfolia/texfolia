/**
 * What a list row's text says: names separated by commas, or for single
 * characters, each in double quotes. A string says why it can't be read.
 */
export function parseList(text: string, single?: boolean): string[] | string {
  if (!single)
    return text
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const items: string[] = [];
  const rest = text.replaceAll(/"((?:[^"\\]|\\.)*)"/g, (_, body: string) => {
    try {
      items.push(JSON.parse(`"${body}"`) as string);
      return "";
    } catch {
      return "\0";
    }
  });
  return rest.trim() === ""
    ? items
    : 'Write each character in double quotes, such as " " ",".';
}
