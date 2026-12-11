/** What the controllers need from whatever they run on. */

export interface TextStore {
  load(): Promise<string | undefined>;
  save(text: string): Promise<void>;
}

export interface Session {
  readonly server: string;
  readonly userId: string;
  readonly email: string;
  readonly refreshToken: string;
}

export interface SessionStore {
  /** False when there is nowhere safe to keep the sign-in. */
  available(): Promise<boolean>;
  load(): Promise<Session | undefined>;
  save(session: Session): Promise<void>;
  clear(): Promise<void>;
}

/** One sign-in, waiting for the person to finish in their browser (PKCE). */
export interface SignInAttempt {
  readonly server: string;
  readonly state: string;
  readonly codeVerifier: string;
  /** The sign-in page, told where to send the browser afterwards. */
  url(redirectUri: string): string;
  complete(code: string, redirectUri: string): Promise<void>;
}
