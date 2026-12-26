/** What to tell someone who has hit the sign-in limit, from the server's X-Retry-After (seconds). */
export function tooManyAttempts(retryAfter: string | null | undefined) {
  const minutes = Math.ceil(Number(retryAfter) / 60);
  if (!(minutes >= 1)) return "Too many attempts. Try again in a few minutes.";
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
