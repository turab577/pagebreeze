/**
 * Breaks text into lines no wider than `maxWidth`, at spaces where possible
 * (a word longer than a whole line is split). "\n" always starts a new line.
 * `measure` returns a string's width in the same units as `maxWidth`.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  const fits = (s: string) => measure(s.trimEnd()) <= maxWidth;
  for (const para of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of para.split(/(?<= )/)) {
      // word keeps its trailing space
      if (line && !fits(line + word)) {
        out.push(line.trimEnd());
        line = word;
      } else line += word;
      if (fits(line)) continue;
      // A single word wider than the line: split it by characters.
      let part = "";
      for (const ch of line) {
        if (part && !fits(part + ch)) {
          out.push(part);
          part = "";
        }
        part += ch;
      }
      line = part;
    }
    out.push(line.trimEnd());
  }
  return out;
}
