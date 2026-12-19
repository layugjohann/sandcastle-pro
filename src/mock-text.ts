export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function titleCase(text: string): string {
  return text.split(" ").map(capitalize).join(" ");
}

export function headline(text: string): string {
  return titleCase(text).slice(0, 10).trimEnd();
}

export function reverseWords(text: string): string {
  return text.split(" ").reverse().join(" ");
}
