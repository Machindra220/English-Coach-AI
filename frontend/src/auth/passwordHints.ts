/** Live hints under the password field. The backend enforces the real rules. */
export const MIN_PASSWORD = 10;

export function passwordHints(password: string, email: string) {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return [
    { ok: password.length >= MIN_PASSWORD, text: `At least ${MIN_PASSWORD} characters` },
    { ok: new Set(password.toLowerCase()).size > 4, text: "Not just repeated characters" },
    { ok: !(local.length >= 4 && password.toLowerCase().includes(local)), text: "Doesn't contain your email name" },
  ];
}
