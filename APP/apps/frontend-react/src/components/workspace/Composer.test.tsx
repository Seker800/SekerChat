import '@testing-library/jest-dom/vitest';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from './Composer';
import { createStore } from 'zustand/vanilla';
import { appI18n } from '../../i18n/i18n';

vi.mock('../../hooks/useMediaQuery', () => ({
  useMediaQuery: () => true,
}));

describe('Composer attachment picker', () => {
  afterEach(() => {
    cleanup();
    void appI18n.changeLanguage('zh-CN');
  });

  it('renders the primary composing actions in English when selected', async () => {
    await appI18n.changeLanguage('en');

    render(
      <Composer
        channelName="general"
        text="hello"
        isSending={false}
        isUploading={false}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={() => undefined}
        onSend={() => undefined}
      />,
    );

    expect(screen.getByPlaceholderText('Message #general')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.getByTitle('Upload image or video')).toBeInTheDocument();
    expect(screen.getByTitle('Upload file')).toBeInTheDocument();
  });

  it('uses separate media and file inputs on narrow viewports', () => {
    const pickedMedia = new File(['img'], 'image.png', { type: 'image/png' });
    const pickedFile = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const onPickAttachments = vi.fn();

    render(
      <Composer
        channelName="general"
        text=""
        isSending={false}
        isUploading={false}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={onPickAttachments}
        onSend={() => undefined}
      />,
    );

    const mediaInput = screen.getByTestId('composer-media-input');
    const fileInput = screen.getByTestId('composer-attachment-input');

    expect(screen.getByTitle('上传图片或视频')).toHaveAttribute('for', 'composer-media-input');
    expect(screen.getByTitle('上传文件')).toHaveAttribute('for', 'composer-file-input');

    fireEvent.change(mediaInput, { target: { files: [pickedMedia] } });
    expect(onPickAttachments).toHaveBeenNthCalledWith(1, [pickedMedia]);

    fireEvent.change(fileInput, { target: { files: [pickedFile] } });
    expect(onPickAttachments).toHaveBeenNthCalledWith(2, [pickedFile]);
  });

  it('keeps text sending available while attachments are uploading', () => {
    const onSend = vi.fn();

    render(
      <Composer
        channelName="general"
        text="hello"
        isSending={false}
        isUploading={true}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={() => undefined}
        onSend={onSend}
      />,
    );

    const sendButton = screen.getByRole('button', { name: '发送' });
    expect(sendButton).toBeEnabled();

    fireEvent.click(sendButton);
    expect(onSend).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId('message-composer'), { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it('uploads clipboard images when pasting into the composer', () => {
    const onPickAttachments = vi.fn();
    const clipboardImage = new File(['img'], '', { type: 'image/png' });

    render(
      <Composer
        channelName="general"
        text=""
        isSending={false}
        isUploading={false}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={onPickAttachments}
        onSend={() => undefined}
      />,
    );

    const composer = screen.getByTestId('message-composer');
    const pasteEvent = createEvent.paste(composer);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [clipboardImage],
        items: [],
      },
    });

    fireEvent(composer, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(onPickAttachments).toHaveBeenCalledTimes(1);
    const [[uploadedFiles]] = onPickAttachments.mock.calls as [[File[]]];
    expect(uploadedFiles).toHaveLength(1);
    expect(uploadedFiles[0]?.type).toBe('image/png');
    expect(uploadedFiles[0]?.name).toMatch(/^clipboard-image-\d+\.png$/);
  });

  it('offers to skip unreadable pasted images instead of dropping the whole paste', () => {
    const skipImages = vi.fn();
    render(
      <Composer
        channelName="general"
        text=""
        isSending={false}
        isUploading={false}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={() => undefined}
        onSend={() => undefined}
        pasteBatch={{
          sent: 0,
          total: 3,
          queued: 0,
          unreadable: 2,
          error: '2 张图片无法读取：不支持 file: 形式的图片地址',
          retry: () => undefined,
          skipImages,
          discard: () => undefined,
        }}
      />,
    );

    expect(screen.getByTestId('clipboard-batch-status')).toHaveTextContent('已发送 0 / 3 条');
    fireEvent.click(screen.getByRole('button', { name: '跳过 2 张图片并继续' }));
    expect(skipImages).toHaveBeenCalledTimes(1);
  });

  it('dispatches ordered HTML content immediately without modifying the draft', () => {
    const onPasteContent = vi.fn();
    const onChange = vi.fn();
    render(<Composer channelName="general" text="existing draft" isSending={false} isUploading={false}
      replyTarget={null} onChange={onChange} onClearReply={() => undefined}
      onPickAttachments={() => undefined} onSend={() => undefined} onPasteContent={onPasteContent} />);
    const target = screen.getByTestId('message-composer');
    const event = createEvent.paste(target);
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [], items: [], getData: (type: string) => type === 'text/html'
        ? '<p>before</p><img src="https://example.com/a.png"><p>after</p>' : 'before after',
    } });
    fireEvent(target, event);
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteContent).toHaveBeenCalledWith([
      { kind: 'text', text: 'before' }, { kind: 'image', source: 'https://example.com/a.png' }, { kind: 'text', text: 'after' },
    ]);
    expect(onChange).not.toHaveBeenCalled();
    expect(target).toHaveValue('existing draft');
  });

  it('does not intercept plain text paste', () => {
    const onPickAttachments = vi.fn();

    render(
      <Composer
        channelName="general"
        text=""
        isSending={false}
        isUploading={false}
        replyTarget={null}
        onChange={() => undefined}
        onClearReply={() => undefined}
        onPickAttachments={onPickAttachments}
        onSend={() => undefined}
      />,
    );

    const composer = screen.getByTestId('message-composer');
    const pasteEvent = createEvent.paste(composer);
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [],
        items: [
          {
            kind: 'string',
            type: 'text/plain',
            getAsFile: () => null,
          },
        ],
      },
    });

    fireEvent(composer, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(false);
    expect(onPickAttachments).not.toHaveBeenCalled();
  });

  it('only enables vertical scrolling after the composer reaches its height limit', () => {
    let scrollHeight = 64;
    const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight,
    });

    try {
      const props = {
        channelName: 'general',
        isSending: false,
        isUploading: false,
        replyTarget: null,
        onChange: () => undefined,
        onClearReply: () => undefined,
        onPickAttachments: () => undefined,
        onSend: () => undefined,
      };
      const { rerender } = render(<Composer {...props} text="short" />);
      const composer = screen.getByTestId('message-composer');

      expect(composer).toHaveAttribute('wrap', 'soft');
      expect(composer).toHaveStyle({ height: '64px', overflowY: 'hidden' });

      scrollHeight = 240;
      fireEvent(window, new Event('resize'));

      expect(composer).toHaveStyle({ height: '180px', overflowY: 'auto' });

      scrollHeight = 88;
      rerender(<Composer {...props} text="new text" />);

      expect(composer).toHaveStyle({ height: '88px', overflowY: 'hidden' });
    } finally {
      if (scrollHeightDescriptor) {
        Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', scrollHeightDescriptor);
      } else {
        Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'scrollHeight');
      }
    }
  });
});

describe('Composer keyboard shortcuts', () => {
  afterEach(cleanup);
  it.each([{ isComposing: true }, { isComposing: false, keyCode: 229 }])(
    'leaves Enter to the IME before sending on the next Enter (%j)',
    (ime) => {
      const onSend = vi.fn();
      render(
        <Composer
          channelName="general"
          text="输入ai"
          isSending={false}
          isUploading={false}
          replyTarget={null}
          onChange={() => undefined}
          onClearReply={() => undefined}
          onPickAttachments={() => undefined}
          onSend={onSend}
        />,
      );
      const input = screen.getByTestId('message-composer');
      expect(fireEvent.keyDown(input, { key: 'Enter', ...ime })).toBe(true);
      expect(onSend).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSend).toHaveBeenCalledTimes(1);
    },
  );

  it('uses shared member completion without submitting the draft', () => {
    const draftStore = createStore(() => ({ text: '' }));
    const onSend = vi.fn();
    render(<Composer draftStore={draftStore} groupMembers={[
      { userId: 'member-1', displayName: '同事', email: 'colleague@example.test' },
    ]} channelName="general" text="" isSending={false} isUploading={false} replyTarget={null}
      onChange={(text) => draftStore.setState({ text })} onClearReply={() => undefined}
      onPickAttachments={() => undefined} onSend={onSend} />);
    const input = screen.getByTestId('message-composer');
    fireEvent.change(input, { target: { value: '@同' } });
    expect(screen.getByTestId('mention-dropdown')).toHaveTextContent('同事');
    expect(fireEvent.keyDown(input, { key: 'Enter', isComposing: true })).toBe(true);
    expect(draftStore.getState().text).toBe('@同');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(draftStore.getState().text).toBe('@同事 ');
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
