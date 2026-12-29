import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { Markdown } from '@tiptap/markdown';
import { JournalImage } from './JournalImage';
import { WikiLink } from './WikiLink';
import { ChecklistInput } from './ChecklistInput';
import { JournalHeading, JournalParagraph } from './JournalTextBlocks';

export function createJournalExtensions(isAr: boolean) {
  return [
    StarterKit.configure({
      heading: false,
      paragraph: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' }
      },
      codeBlock: { HTMLAttributes: { class: 'j-code-block' } }
    }),
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Placeholder.configure({
      emptyEditorClass: 'is-editor-empty',
      emptyNodeClass: 'is-empty',
      placeholder: ({ node }) =>
        node.type.name === 'heading'
          ? isAr ? 'عنوان…' : 'Heading…'
          : isAr ? 'ابدأ الكتابة…' : 'Start writing…'
    }),
    Markdown.configure({ indentation: { style: 'space', size: 2 } }),
    JournalImage.configure({
      inline: false,
      allowBase64: false,
      HTMLAttributes: { class: 'j-image' }
    }),
    JournalParagraph,
    JournalHeading.configure({ levels: [1, 2, 3] }),
    WikiLink,
    ChecklistInput
  ];
}
