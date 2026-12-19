export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function titleCase(text: string): string {
  return text.split(" ").map(capitalize).join(" ");
}

export function reverseWords(text: string): string {
  return text.split(" ").reverse().join(" ");
}
