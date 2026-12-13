import type {
  SubscriptionAttachment,
  SubscriptionPost,
  SubscriptionPostInput,
} from '../../../lib/subscriptions-api';

let editorSessionSequence = 0;

export function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export interface EditorState {
  sessionKey: string;
  post: SubscriptionPost | null;
  input: SubscriptionPostInput;
  draftId: string;
  files: File[];
  attachments: SubscriptionAttachment[];
  uploadedFileKeys: Set<string>;
  progress: Record<string, number>;
  isBusy: boolean;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  error: string;
}

export function createEditorState(post?: SubscriptionPost | null): EditorState {
  return {
    sessionKey: `${post?.id ?? 'new'}-${(editorSessionSequence += 1)}`,
    post: post ?? null,
    input: post
      ? { title: post.title, body: post.body, tags: [...post.tags] }
      : { title: '', body: '', tags: [] },
    draftId: post?.id ?? '',
    files: [],
    attachments: [...(post?.attachments ?? [])],
    uploadedFileKeys: new Set(),
    progress: {},
    isBusy: false,
    saveStatus: 'idle',
    error: '',
  };
}

export function uniqueAttachments(attachments: SubscriptionAttachment[]): SubscriptionAttachment[] {
  return [...new Map(attachments.map((attachment) => [attachment.id, attachment])).values()];
}

export function isDownloadableAttachment(attachment: SubscriptionAttachment): boolean {
  return attachment.usage === 'DOWNLOADABLE_FILE';
}
