/** Deepest app-created folder (top-level folder = depth 0). */
export const MAX_DRIVE_FOLDER_DEPTH = 63;
/**
 * Safety ceiling for recursive queries. It must sit above the enforced folder
 * depth so an app-created tree is never truncated by a traversal guard.
 */
export const MAX_DRIVE_TRAVERSAL_DEPTH = 64;
