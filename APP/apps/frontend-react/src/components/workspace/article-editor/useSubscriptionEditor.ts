import { actionFeedback } from '../../../utils/actionFeedback';
import { useEffect, useRef, useState } from 'react';
import { useUploadSignal } from '../../../hooks/useUploadSignal';
import { uploadFileViaMultipart } from '../../../lib/multipart-upload';
import {
  createSubscriptionDraft,
  updateSubscriptionPost,
  publishSubscriptionPost,
  type SubscriptionAttachment,
  type SubscriptionPostInput,
} from '../../../lib/subscriptions-api';
import { SubscriptionDraftController } from './SubscriptionDraftController';
import { type EditorState, fileKey, uniqueAttachments } from './subscriptionEditorState';
import { formatBytes } from './subscriptionFormat';

export interface SubscriptionEditorProps {
  accessToken: string;
  initial: EditorState;
  attachmentMaxBytes: number;
  onClose: () => void;
  onSubmitted: (publishedId?: string) => Promise<void>;
}

function sameInput(left: SubscriptionPostInput, right: SubscriptionPostInput) {
  return (
    left === right ||
    (left.title === right.title &&
      left.body === right.body &&
      left.tags.length === right.tags.length &&
      left.tags.every((tag, index) => tag === right.tags[index]))
  );
}

export function useSubscriptionEditor({
  accessToken,
  initial,
  attachmentMaxBytes,
  onClose,
  onSubmitted,
}: SubscriptionEditorProps) {
  const getUploadSignal = useUploadSignal();
  const [editor, setEditor] = useState(initial);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const lastSavedInput = useRef(initial.input);
  const imageUploadReservationsRef = useRef(0);
  const [controller] = useState(
    () =>
      new SubscriptionDraftController({
        draftId: initial.draftId,
        create: (input) => createSubscriptionDraft(accessToken, input),
        update: (draftId, input) => updateSubscriptionPost(accessToken, draftId, input),
        onSaved: (savedPost) => {
          setEditor((current) =>
            current
              ? {
                  ...current,
                  post: savedPost,
                  draftId: savedPost.id,
                  attachments: uniqueAttachments([
                    ...current.attachments,
                    ...savedPost.attachments,
                  ]),
                }
              : current,
          );
        },
      }),
  );
  const queueDownloadAttachments = (incomingFiles: File[]) => {
    setEditor((current) => {
      if (!current || current.isBusy || incomingFiles.length === 0) return current;
      const availableSlots = Math.max(0, 5 - current.attachments.length);
      const queuedFiles = new Map(current.files.map((file) => [fileKey(file), file]));
      for (const file of incomingFiles) queuedFiles.set(fileKey(file), file);
      return {
        ...current,
        files: [...queuedFiles.values()].slice(0, availableSlots),
        error: '',
      };
    });
  };

  const persistEditorInput = async (input: SubscriptionPostInput): Promise<string> => {
    setEditor((current) => (current ? { ...current, saveStatus: 'saving' } : current));
    try {
      const draftId = await controller.ensureDraft(input);
      lastSavedInput.current = input;
      setEditor((current) =>
        current
          ? {
              ...current,
              saveStatus: sameInput(current.input, input) ? 'saved' : 'idle',
            }
          : current,
      );
      return draftId;
    } catch (error) {
      setEditor((current) =>
        current
          ? {
              ...current,
              saveStatus: 'error',
              error: error instanceof Error ? error.message : '草稿保存失败。',
            }
          : current,
      );
      throw error;
    }
  };

  const closeEditor = async () => {
    const current = editorRef.current;
    if (!current || current.isBusy) return;
    if (!sameInput(current.input, lastSavedInput.current)) {
      try {
        await persistEditorInput(current.input);
      } catch {
        return;
      }
    }
    onClose();
  };

  useEffect(() => {
    const input = editor.input;
    if (sameInput(input, lastSavedInput.current)) return undefined;
    const timeout = window.setTimeout(() => {
      void persistEditorInput(input).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timeout);
  }, [editor.input]);

  const uploadEditorFile = async (
    targetId: string,
    file: File,
    usage: SubscriptionAttachment['usage'],
  ): Promise<SubscriptionAttachment> => {
    const key = fileKey(file);
    const result = await uploadFileViaMultipart(
      accessToken,
      'SUBSCRIPTION_ATTACHMENT',
      targetId,
      file,
      (progress) => {
        setEditor((latest) =>
          latest
            ? { ...latest, progress: { ...latest.progress, [key]: progress.percent } }
            : latest,
        );
      },
      getUploadSignal(),
      { subscriptionUsage: usage },
    );
    if (result.finalized.kind !== 'SUBSCRIPTION_ATTACHMENT') {
      throw new Error('附件上传结果不正确。');
    }
    const attachment = result.finalized.attachment;
    setEditor((latest) => {
      if (!latest) return latest;
      const uploadedFileKeys = new Set(latest.uploadedFileKeys);
      uploadedFileKeys.add(key);
      return {
        ...latest,
        uploadedFileKeys,
        attachments: uniqueAttachments([...latest.attachments, attachment]),
      };
    });
    return attachment;
  };

  const uploadEditorImage = async (file: File): Promise<string> => {
    const current = editorRef.current;
    if (!current) throw new Error('文章编辑会话已结束。');
    if (!file.type.startsWith('image/')) {
      throw new Error('请选择图片文件。');
    }
    if (file.size > attachmentMaxBytes) {
      throw new Error(`“${file.name}”超过 ${formatBytes(attachmentMaxBytes)} 限制。`);
    }
    if (
      current.attachments.length + current.files.length + imageUploadReservationsRef.current >=
      5
    ) {
      throw new Error('每篇内容最多 5 个附件。');
    }
    imageUploadReservationsRef.current += 1;
    setEditor((latest) => (latest ? { ...latest, isBusy: true, error: '' } : latest));
    try {
      const targetId = await persistEditorInput(current.input);
      const attachment = await uploadEditorFile(targetId, file, 'INLINE_IMAGE');
      actionFeedback('upload');
      return `attachment://${attachment.id}`;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) actionFeedback('error');
      setEditor((latest) =>
        latest
          ? {
              ...latest,
              error: error instanceof Error ? error.message : '图片上传失败。',
            }
          : latest,
      );
      throw error;
    } finally {
      imageUploadReservationsRef.current -= 1;
      setEditor((latest) =>
        latest
          ? {
              ...latest,
              isBusy: imageUploadReservationsRef.current > 0,
            }
          : latest,
      );
    }
  };

  const submitEditor = async () => {
    if (!editor || editor.isBusy) return;
    const title = editor.input.title.trim();
    if (!title) {
      setEditor({ ...editor, error: '请填写标题。' });
      return;
    }
    const oversized = editor.files.find((file) => file.size > attachmentMaxBytes);
    if (oversized) {
      setEditor({
        ...editor,
        error: `“${oversized.name}”超过 ${formatBytes(attachmentMaxBytes)} 限制。`,
      });
      return;
    }
    if (editor.files.length + editor.attachments.length > 5) {
      setEditor({ ...editor, error: '每篇内容最多 5 个附件。' });
      return;
    }

    setEditor({ ...editor, isBusy: true, error: '' });
    try {
      const targetId = await persistEditorInput(editor.input);
      let uploaded = false;
      for (const file of editor.files) {
        if (editor.uploadedFileKeys.has(fileKey(file))) continue;
        await uploadEditorFile(targetId, file, 'DOWNLOADABLE_FILE');
        uploaded = true;
      }
      if (!editor.post || editor.post.status === 'DRAFT') {
        await publishSubscriptionPost(accessToken, targetId);
      }
      await onSubmitted(editor.post?.status === 'PUBLISHED' ? targetId : undefined);
      if (uploaded) actionFeedback('upload');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) actionFeedback('error');
      setEditor((current) =>
        current
          ? {
              ...current,
              isBusy: false,
              error: error instanceof Error ? error.message : '发布失败，请重试。',
            }
          : current,
      );
    }
  };

  return {
    editor,
    setEditor,
    submitEditor,
    closeEditor,
    uploadEditorImage,
    queueDownloadAttachments,
  };
}
