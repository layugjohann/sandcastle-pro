import { createInterface } from "node:readline";

/**
 * Opens a prompt on the terminal for `use`, and closes it afterwards. `ask` rejects when the user closes
 * input (Ctrl-D, Ctrl-C) instead of answering. Between questions the terminal is left to what `use` runs.
 */
export async function withTerminalPrompt<T>(use: (ask: (question: string) => Promise<string>) => Promise<T>): Promise<T> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  terminal.once("close", () => (closed = true));
  const cancelled = () => new Error("init cancelled: nothing was written.");
  const ask = (question: string) =>
    new Promise<string>((resolve, reject) => {
      if (closed) return reject(cancelled());
      const onClose = () => reject(cancelled());
      terminal.once("close", onClose);
      // A command run between questions (`claude setup-token`) may have changed the terminal's mode.
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      terminal.question(question, (answer) => {
        terminal.off("close", onClose);
        // Stop reading between questions, so a command `init` runs gets the user's keys.
        terminal.pause();
        resolve(answer);
      });
    });
  try {
    return await use(ask);
  } finally {
    terminal.close();
  }
}
