// Records third-party fetches the integration stubs did not answer. The
// afterEach in helpers/setup.ts asserts it is empty, so a new or mistyped
// endpoint fails the test instead of being absorbed as a silent 404.
const unexpected: string[] = [];

export function noteUnexpectedFetch(url: string): void {
  unexpected.push(url);
}

export function assertNoUnexpectedFetch(): void {
  if (unexpected.length === 0) {
    return;
  }
  const urls = unexpected.splice(0).join('\n');
  throw new Error(`Unexpected third-party fetch with no stub:\n${urls}`);
}
