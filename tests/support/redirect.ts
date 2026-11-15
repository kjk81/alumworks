/** What the mocked next/navigation redirect() throws, mirroring Next's control-flow throw. */
export class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`NEXT_REDIRECT ${url}`);
  }
}
