<script setup lang="ts">
import type { EditorToolbarItem } from '@nuxt/ui'

/**
 * Full markdown editor for the fan page body (Nuxt UI Editor).
 *
 * The stored value is markdown, so the same string is rendered by Comark on
 * the public fan page. Image insertion is exposed to the parent (asset picker
 * / URL) and lands at the caret via tiptap's setImage command.
 */
interface ImageCommand {
  focus: () => ImageCommand
  setImage: (attrs: { src: string, alt: string }) => ImageCommand
  run: () => boolean
}

interface EditorHost {
  editor?: { chain: () => ImageCommand }
}

const model = defineModel<string>({ default: '' })

defineProps<{ disabled?: boolean }>()

const TOOLBAR: EditorToolbarItem[] = [
  { kind: 'mark', mark: 'bold', icon: 'i-lucide-bold' },
  { kind: 'mark', mark: 'italic', icon: 'i-lucide-italic' },
  { kind: 'mark', mark: 'strike', icon: 'i-lucide-strikethrough' },
  { kind: 'mark', mark: 'code', icon: 'i-lucide-code' },
  { kind: 'heading', level: 1, icon: 'i-lucide-heading-1' },
  { kind: 'heading', level: 2, icon: 'i-lucide-heading-2' },
  { kind: 'heading', level: 3, icon: 'i-lucide-heading-3' },
  { kind: 'bulletList', icon: 'i-lucide-list' },
  { kind: 'orderedList', icon: 'i-lucide-list-ordered' },
  { kind: 'taskList', icon: 'i-lucide-list-checks' },
  { kind: 'blockquote', icon: 'i-lucide-quote' },
  { kind: 'codeBlock', icon: 'i-lucide-square-code' },
  { kind: 'horizontalRule', icon: 'i-lucide-minus' },
  { kind: 'link', icon: 'i-lucide-link' },
  { kind: 'image', icon: 'i-lucide-image' },
  { kind: 'undo', icon: 'i-lucide-undo-2' },
  { kind: 'redo', icon: 'i-lucide-redo-2' },
]

let host: EditorHost | null = null

function captureEditor(instance: unknown) {
  const editor = (instance as EditorHost | null)?.editor
  host = editor ? (instance as EditorHost) : null
}

/** Insert a picked asset image at the caret. */
function insertImage(src: string, alt = '') {
  if (host?.editor) {
    host.editor.chain().focus().setImage({ src, alt }).run()
    return
  }
  model.value = `${model.value.trimEnd()}${model.value.trim() ? '\n\n' : ''}![${alt}](${src})`
}

defineExpose({ insertImage })
</script>

<template>
  <UEditor
    v-slot="{ editor: tiptap }"
    v-model="model"
    content-type="markdown"
    class="w-full"
    :disabled="disabled"
    :ref="captureEditor"
    data-testid="fan-markdown-editor"
  >
    <UEditorToolbar :editor="tiptap" :items="TOOLBAR" />
  </UEditor>
</template>
