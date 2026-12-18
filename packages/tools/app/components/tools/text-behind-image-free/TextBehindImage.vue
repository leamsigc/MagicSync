<i18n src="#site/app/pages/tools/text-behind-image-free/index.json"></i18n>
<script lang="ts" setup>
import TextBehindImageEditor from './TextBehindImageEditor.vue';
const { t } = useI18n();

interface EditorProps {
  text?: string;
  baseImage: HTMLImageElement | null;
  overlayImage: HTMLImageElement | null;
  textOverImage: boolean;
}

const { isRunning, run, result, start, progress } = useImageTransformer();
const toast = useToast();
const viewState = ref<'EDITING' | 'PREVIEW' | 'REMOVE_BG'>('REMOVE_BG');

const files = ref<File[]>([]);

const originalImage = ref<File[]>([]);

const isLoading = ref(false);
const isProcessing = ref(false);

const editorProps = ref<EditorProps>({
  text: 'Hello World',
  baseImage: null,
  overlayImage: null,
  textOverImage: false,
});


type ImageStatus = {
  id: number;
  isLoading: boolean;
};

const imageStatuses = ref<ImageStatus[]>([]);


const getPreview = (file: File) => {
  return URL.createObjectURL(file);
};

const removeBg = async (file: File, i: number) => {
  if (imageStatuses.value[i]) {
    imageStatuses.value[i].isLoading = true;
  }
  try {
    await run(file);
    originalImage.value.push(file);
  } catch (error) {
    log.error({ message: 'Error removing background', error: String(error) });
  } finally {
    if (imageStatuses.value[i]) {
      imageStatuses.value[i].isLoading = false;
    }
  }
};
// Data URLs (not blob:) are required here: the export library embeds images
// by fetching their src, and the site CSP connect-src blocks blob:/data:
// fetches. A data: src is already inline, so the export embeds it untouched.
const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(file);
  });

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Image failed to load'));
    image.src = src;
  });

const editImage = async () => {
  const baseFile = originalImage.value[0];
  const overlayFile = result.value[0];
  if (!baseFile || !overlayFile) return;
  try {
    const [baseSrc, overlaySrc] = await Promise.all([
      readFileAsDataUrl(baseFile),
      readFileAsDataUrl(overlayFile),
    ]);
    const [baseImage, overlayImage] = await Promise.all([
      loadImage(baseSrc),
      loadImage(overlaySrc),
    ]);
    editorProps.value.baseImage = baseImage;
    editorProps.value.overlayImage = overlayImage;
    editorProps.value.textOverImage = true;
    viewState.value = 'EDITING';
  } catch (error) {
    log.error({ message: 'Failed to prepare editor images', error: String(error) });
    toast.add({ title: t('editor_load_failed'), color: 'error' });
  }
};

onMounted(async () => {
  await start();
});

const onFileDrop = async (f: File | null | undefined) => {
  const isSingleFile = f instanceof File;

  if (isSingleFile) {
    files.value.push(f);
    imageStatuses.value.push({
      id: Date.now(),
      isLoading: false,
    })

    if (files.value.length) {
      log.debug({ message: 'Removing bg ' });
      removeBg(files.value[0] as File, 0);
      isProcessing.value = false;
      viewState.value = 'PREVIEW';
    }
  }
};

const isAnyImageInProgress = computed(() => {
  return imageStatuses.value.some((status) => status.isLoading);
});

const clear = () => {
  files.value = [];
  result.value = [];
  originalImage.value = [];
  imageStatuses.value = [];
  editorProps.value.baseImage = null;
  editorProps.value.overlayImage = null;
  editorProps.value.textOverImage = false;
  viewState.value = 'REMOVE_BG';
};
const benefits = ref([
  {
    icon: 'lucide:blocks',
    title: t('benefit_drag_title'),
    description: t('benefit_drag_desc'),
  },
  {
    icon: 'lucide:file-image',
    title: t('benefit_bg_title'),
    description: t('benefit_bg_desc'),
  },
  {
    icon: 'lucide:text',
    title: t('benefit_text_title'),
    description: t('benefit_text_desc'),
  },
  {
    icon: 'lucide:edit',
    title: t('benefit_edit_title'),
    description: t('benefit_edit_desc'),
  },
  {
    icon: 'lucide:download',
    title: t('benefit_download_title'),
    description: t('benefit_download_desc'),
  },
]);
</script>

<template>
  <section class=" w-full">
    <BaseHeader />
    <BaseBenefits v-if="viewState === 'REMOVE_BG'" :items="benefits">
      <template #title>
        {{ t('how_it_works') }}
      </template>
      <template #subtitle>
        {{ t('step_by_step') }}
      </template>
      <template #description>
        {{ t('how_it_works_desc') }}
      </template>
    </BaseBenefits>

    <div class="min-h-screen flex flex-col overflow-hidden w-full">
      <div class="flex flex-1 overflow-hidden w-full">
        <main class="flex-1 flex items-center justify-center p-8 md:p-12 lg:p-16 relative overflow-hidden">
          <div class="absolute inset-0  opacity-50 blur-3xl" />

          <div class="w-full h-full  rounded-2xl shadow-2xl relative canvas-grid flex items-center justify-center">

            <div
v-if="isLoading || isAnyImageInProgress"
              class="absolute inset-0 bg-gray-800/80  flex items-center justify-center rounded-2xl z-10">
              <div class="flex flex-col items-center space-y-4 text-gray-300">
                <Icon name="svg-spinners:270-ring-with-bg" class="w-10 h-10" />
                <span>{{ t('loading_model') }}</span>
              </div>
            </div>

            <div
v-if="!isLoading && (viewState === 'REMOVE_BG' || !files.length)"
              class="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2   p-5 rounded-xl  w-96 text-sm flex flex-col items-center space-y-4">
              <UFileUpload
accept="image/*" :label="t('drop_image')" :description="t('drop_image_desc')"
                :multiple="false" class="w-96 min-h-80" @update:model-value="onFileDrop" />
            </div>

            <div v-if="viewState === 'PREVIEW'" class="grid place-items-center md:grid-cols-1 py-8 mt-8 ">
              <div
v-if="isRunning || result.length === 0"
                class="flex flex-col items-center justify-center space-y-4 text-gray-300">
                <Icon name="svg-spinners:270-ring-with-bg" class="w-10 h-10" />
                <span>{{ t('processing_image') }}</span>
              </div>

              <section v-for="(file, index) in result" v-if="result.length > 0" :key="file.name" class="relative">
                <NuxtImg :key="file.name" :src="getPreview(file)" alt="base image" class="rounded max-h-screen" />
                <div
v-if="isRunning"
                  class="absolute inset-0 bg-slate-950/80 text-blue-50 dark:bg-slate-950/60 flex items-center justify-center">
                  <Icon name="svg-spinners:270-ring-with-bg" />
                  <div class="ml-5">{{ t('removing_background') }}</div>
                </div>
                <section class="absolute inset-0 grid place-content-center">
                  <UButton data-testid="tbi-use-image" @click="editImage">{{ t('use_image') }}</UButton>
                </section>
              </section>
            </div>

            <section v-if="viewState === 'EDITING'" class="min-h-full min-w-full  mt-10">
              <TextBehindImageEditor
v-if="editorProps.baseImage && editorProps.overlayImage && editorProps.text"
                :base-image="editorProps.baseImage" :overlay-image="editorProps.overlayImage" :text="editorProps.text"
                :text-over-image="editorProps.textOverImage" @reset="clear" />
            </section>

          </div>
        </main>
      </div>
    </div>
  </section>
</template>
<style scoped>
.canvas-grid {
  background-image:
    linear-gradient(to right, rgba(255, 255, 255, 0.05) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
  background-size: 40px 40px;
}

::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: #2d3748;
  border-radius: 10px;
}

::-webkit-scrollbar-thumb {
  background: #4a5568;
  border-radius: 10px;
}

::-webkit-scrollbar-thumb:hover {
  background: #718096;
}



.font-roboto {
  font-family: Roboto, sans-serif;

}


.font-open-sans {
  font-family: "Open Sans", sans-serif;
}


.font-lato {
  font-family: Lato, sans-serif;

}


.font-montserrat {
  font-family: Montserrat, sans-serif;
}


.font-poppins {
  font-family: Poppins, sans-serif;
}

.font-meta {
  font-family: "Meta", sans-serif;
}


.font-playfair-display {
  font-family: "Playfair Display", serif
}



.font-sigmar {
  font-family: "Sigmar", serif;
}


.font-rancho {
  font-family: Rancho, cursive,
}

.font-oswald {
  font-family: "Oswald", sans-serif;
}


.font-bebas-neue {
  font-family: "Bebas Neue", sans-serif;
}

.font-anton {
  font-family: "Anton", sans-serif;
}


.font-playfair-display {

  font-family: "Playfair Display", serif;
}

.font-raleway {
  font-family: "Raleway", sans-serif;
}

.font-bungee {
  font-family: "Bungee", cursive;
}

.font-abril-fatface {
  font-family: "Abril Fatface", serif;
}


.font-fredoka-one {
  font-family: "Fredoka One", sans-serif;
}

.font-amatic-sc {
  font-family: "Amatic SC", cursive;
}


.font-lobster {
  font-family: "Lobster", cursive;
}

.font-unica-one {
  font-family: "Unica One", sans-serif;
}


.font-orbitron {
  font-family: "Orbitron", sans-serif;
}

.font-exo-2 {
  font-family: "Exo 2", sans-serif;
}

.font-chivo {
  font-family: "Chivo", sans-serif;
}

.font-cinzel {
  font-family: "Cinzel", serif;
}


.font-bangers {
  font-family: "Bangers", cursive,
}
</style>
