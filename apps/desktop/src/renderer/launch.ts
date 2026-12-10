/** What the command line asked for, passed to the page in its address by the main process. */
const query = new URLSearchParams(window.location.search);

/** The profile of an Extension Development Host window, or null in the everyday app. */
export const devHostProfile: string | null = query.get('devhost');
export const installRequested = query.has('install');
