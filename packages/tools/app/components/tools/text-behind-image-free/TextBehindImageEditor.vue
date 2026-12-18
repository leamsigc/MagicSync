<i18n src="#site/app/pages/tools/text-behind-image-free/index.json"></i18n>
<script lang="ts" setup>
import TextBehindImageTextLayer from './TextBehindImageTextLayer.vue';
import TextBehindImageEditorControls from './TextBehindImageEditorControls.vue';
import { domToBlob } from 'modern-screenshot';
import { useMediaQuery } from '@vueuse/core';
import {
  useTextStyles,
  useImageFilterStyles,
  type TextLayer,
  type FontFamilies,
  type AspectRatios,
  type BackgroundControls,
  type FontItem,
  type TextStyle,
  type ImageStyleControls,
} from '../../../composables/tools/text-behind-image-free/useTextStyles';
interface Props {
  text?: string;
  baseImage?: HTMLImageElement;
  overlayImage?: HTMLImageElement;
  textOverImage?: boolean;
  activeLayer?: TextLayer;
  backgroundConfig?: BackgroundControls;
}

const props = withDefaults(defineProps<Props>(), {
  text: '',
  textOverImage: false,
});

const emit = defineEmits(['update:text', 'reset', 'update:activeLayer', 'update:backgroundConfig']);

const textLayers = ref<TextLayer[]>([]);
const activeTextLayerId = ref<string | null>(null);

const activeTextLayer = computed<TextLayer | undefined>(() => {
  return textLayers.value.find(
    (layer: TextLayer) => layer.id === activeTextLayerId.value,
  );
});

const addTextLayer = (layerText = 'New Text Layer') => {
  const newLayer: TextLayer = {
    id: `text-layer-${Date.now()}`,
    text: layerText,
    fontSize: 64,
    fontFamily: 'Arial',
    fontWeight: 'bold',
    fontStyle: 'normal',
    textAlign: 'center',
    color: '#FFFFFF',
    textTransform: undefined,
    textStroke: undefined,
    backgroundGradient: undefined,
    backgroundClip: undefined,
    shadow: {
      enabled: true,
      color: '#000000',
      multiShadow: undefined,
      blur: 4,
      offsetX: 2,
      offsetY: 2,
    },
    scale: 1,
    positionX: 50,
    positionY: 50,
    zIndex: 1,
  };
  textLayers.value.push(newLayer);
  activeTextLayerId.value = newLayer.id;
};

const deleteTextLayer = (id: string) => {
  const remainingLayers = textLayers.value.filter(
    (layer: TextLayer) => layer.id !== id,
  );
  if (activeTextLayerId.value === id) {
    const newActiveLayer = remainingLayers[0];
    if (newActiveLayer) {
      activeTextLayerId.value = newActiveLayer.id;
    } else {
      activeTextLayerId.value = null;
    }
  }
  textLayers.value = remainingLayers;
  if (textLayers.value.length === 0) {
    addTextLayer();
  }
};
addTextLayer();
onMounted(() => {
  if (textLayers.value.length === 0) {
    addTextLayer();
  }
});

const textControls = computed<TextLayer | undefined>({
  get() {
    return activeTextLayer.value;
  },
  set(newValue) {
    if (activeTextLayer.value && newValue) {
      Object.assign(activeTextLayer.value, newValue);
      emit('update:text', newValue.text);
    }
  },
});

const fontFamilies: FontFamilies = {
  system: [
    { cssClass: 'arial', name: 'Arial', family: 'Arial, sans-serif' },
    {
      cssClass: 'helvetica',
      name: 'Helvetica',
      family: 'Helvetica, sans-serif',
    },
    { cssClass: 'verdana', name: 'Verdana', family: 'Verdana, sans-serif' },
    { cssClass: 'tahoma', name: 'Tahoma', family: 'Tahoma, sans-serif' },
    {
      cssClass: 'trebuchet',
      name: 'Trebuchet MS',
      family: '"Trebuchet MS", sans-serif',
    },
    { cssClass: 'system', name: 'System UI', family: 'system-ui, sans-serif' },

    {
      cssClass: 'times',
      name: 'Times New Roman',
      family: '"Times New Roman", serif',
    },
    { cssClass: 'georgia', name: 'Georgia', family: 'Georgia, serif' },
    { cssClass: 'garamond', name: 'Garamond', family: 'Garamond, serif' },

    {
      cssClass: 'courier',
      name: 'Courier New',
      family: '"Courier New", monospace',
    },
    { cssClass: 'consolas', name: 'Consolas', family: 'Consolas, monospace' },

    { cssClass: 'impact', name: 'Impact', family: 'Impact, fantasy' },
    {
      cssClass: 'comic',
      name: 'Comic Sans MS',
      family: '"Comic Sans MS", cursive',
    },
  ],
  google: [
    { cssClass: 'roboto', name: 'Roboto', family: 'Roboto, sans-serif' },
    { cssClass: 'open', name: 'Open Sans', family: '"Open Sans", sans-serif' },
    { cssClass: 'lato', name: 'Lato', family: 'Lato, sans-serif' },
    {
      cssClass: 'montserrat',
      name: 'Montserrat',
      family: 'Montserrat, sans-serif',
    },
    { cssClass: 'poppins', name: 'Poppins', family: 'Poppins, sans-serif' },
    {
      cssClass: 'playfair',
      name: 'Playfair Display',
      family: '"Playfair Display", serif',
    },
    { cssClass: 'sigmar', name: 'Sigmar', family: ' "Sigmar", serif' },
    { cssClass: 'rancho', name: 'Rancho', family: 'Rancho, cursive' },
    { cssClass: 'oswald', name: 'Oswald', family: '"Oswald", sans-serif' },
    {
      cssClass: 'bebas',
      name: 'Bebas Neue',
      family: '"Bebas Neue", sans-serif',
    },
    { cssClass: 'anton', name: 'Anton', family: '"Anton", sans-serif' },
    {
      cssClass: 'playfair-display',
      name: 'Playfair Display',
      family: '"Playfair Display", serif',
    },
    { cssClass: 'relayway', name: 'Raleway', family: '"Raleway", sans-serif' },
    { cssClass: 'bungee', name: 'Bungee', family: '"Bungee", cursive' },
    {
      cssClass: 'abril',
      name: 'Abril Fatface',
      family: '"Abril Fatface", serif',
    },
    {
      cssClass: 'fredoka',
      name: 'Fredoka One',
      family: '"Fredoka One", sans-serif',
    },
    { cssClass: 'amatic', name: 'Amatic SC', family: '"Amatic SC", cursive' },
    { cssClass: 'lobster', name: 'Lobster', family: '"Lobster", cursive' },
    { cssClass: 'unica', name: 'Unica One', family: '"Unica One", sans-serif' },
    {
      cssClass: 'orbitron',
      name: 'Orbitron',
      family: '"Orbitron", sans-serif',
    },
    { cssClass: 'exo', name: 'Exo 2', family: '"Exo 2", sans-serif' },
    { cssClass: 'chivo', name: 'Chivo', family: '"Chivo", sans-serif' },
    { cssClass: 'cinzel', name: 'Cinzel', family: '"Cinzel", serif' },
    { cssClass: 'bangers', name: 'Bangers', family: '"Bangers", cursive' },
  ],
};

const selectedFontCategory = ref<'system' | 'google'>('system');

const aspectRatio = ref<keyof AspectRatios>('1:1');
const aspectRatios: AspectRatios = {
  '1:1': { width: 1080, height: 1080, label: 'Instagram Square' },
  '4:5': { width: 1080, height: 1350, label: 'Instagram Portrait' },
  '16:9': { width: 1920, height: 1080, label: 'Instagram Landscape' },
  '9:16': { width: 1080, height: 1920, label: 'Instagram Story' },
  '1200:628': { width: 1200, height: 628, label: 'Facebook Share' },
  '851:315': { width: 851, height: 315, label: 'Facebook Cover' },
  '1500:500': { width: 1500, height: 500, label: 'Twitter Header' },
  '1024:512': { width: 1024, height: 512, label: 'Twitter Post' },
  '1584:396': { width: 1584, height: 396, label: 'LinkedIn Cover' },
  '1200:627': { width: 1200, height: 627, label: 'LinkedIn Post' },
  custom: { width: 800, height: 600, label: 'Custom Size' },
  image: { width: 0, height: 0, label: 'Based on Image' },
};

const customSize = reactive({
  width: 800,
  height: 600,
});

const actualDimensions = computed(() => {
  if (aspectRatio.value === 'image' && props.baseImage) {
    return {
      width: props.baseImage.naturalWidth,
      height: props.baseImage.naturalHeight,
    };
  }
  if (aspectRatio.value === 'custom') {
    return customSize;
  }
  return aspectRatios[aspectRatio.value];
});

watch(
  () => props.baseImage,
  (newImage) => {
    if (aspectRatio.value === 'image' && newImage) {
      newImage.onload = () => {
        customSize.width = newImage.naturalWidth;
        customSize.height = newImage.naturalHeight;
      };
    }
  },
);

const { t } = useI18n();
const toast = useToast();
const isExporting = ref(false);

// Blob download via an attached anchor: detached data-URL anchors are
// unreliable for large images, and fetching the data URL back into a Blob
// is blocked by the site CSP (connect-src has no data:).
const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const downloadCanvas = async () => {
  const container = editorContainer.value;
  if (!container) return;

  isExporting.value = true;
  const originalActiveTextLayerId = activeTextLayerId.value;
  activeTextLayerId.value = null;

  try {
    await nextTick();
    const blob = await domToBlob(container, {
      quality: 1,
      width: scaledDimensions.value.width,
      height: scaledDimensions.value.height,
      scale: exportScale.value,
      maximumCanvasSize: 10000,
      timeout: 300000,
    });
    downloadBlob(blob, 'text-over-image.png');
    toast.add({ title: t('export_started'), color: 'success' });
  } catch (error) {
    log.error({ message: 'Text-over-image export failed', error: String(error) });
    toast.add({ title: t('export_failed'), color: 'error' });
  } finally {
    activeTextLayerId.value = originalActiveTextLayerId;
    isExporting.value = false;
  }
};

const activePosition = ref({ top: '0', left: '0' });

const positions = ref<{ top: string; left: string }[]>([
  { top: '0', left: '0' },
  { top: '0', left: '20' },
  { top: '0', left: '50' },
  { top: '0', left: '60' },
  { top: '0', left: '80' },
  { top: '20', left: '0' },
  { top: '20', left: '20' },
  { top: '20', left: '50' },
  { top: '20', left: '60' },
  { top: '20', left: '80' },
  { top: '50', left: '0' },
  { top: '50', left: '20' },
  { top: '50', left: '50' },
  { top: '50', left: '60' },
  { top: '50', left: '80' },
  { top: '60', left: '0' },
  { top: '60', left: '20' },
  { top: '60', left: '50' },
  { top: '60', left: '60' },
  { top: '60', left: '80' },
  { top: '80', left: '0' },
  { top: '80', left: '20' },
  { top: '80', left: '50' },
  { top: '80', left: '60' },
  { top: '80', left: '80' },
]);

const HandlePredefinedPosition = (position: { top: string; left: string }) => {
  if (activeTextLayer.value) {
    activePosition.value = position;
    activeTextLayer.value.positionX = parseInt(position.left);
    activeTextLayer.value.positionY = parseInt(position.top);
  }
};

const backgroundControls = ref<BackgroundControls>({
  type: 'none',
  gradient: {
    direction: '45deg',
    colors: ['#4158D0', '#C850C0', '#FFCC70'],
  },
  image: null,
  opacity: 1,
  predefinedBackgrounds: [
    {
      type: 'gradient',
      name: 'Blue Purple',
      gradient: {
        direction: '45deg',
        colors: ['#4158D0', '#C850C0', '#FFCC70'],
      },
    },
    {
      type: 'gradient',
      name: 'Ocean Blue',
      gradient: {
        direction: '90deg',
        colors: ['#2E3192', '#1BFFFF'],
      },
    },
    {
      type: 'gradient-image',
      name: 'Abstract Pattern',
      gradient: {
        direction: '45deg',
        colors: ['#4158D0aa', '#C850C0aa'],
      },
      image: '/backgrounds/abstract-1.jpg',
    },
  ],
});

const backgroundStyle = computed(() => {
  const styles: Record<string, string> = {};

  switch (backgroundControls.value.type) {
    case 'gradient':
      styles.background = `linear-gradient(${backgroundControls.value.gradient.direction}, ${backgroundControls.value.gradient.colors.join(', ')})`;
      break;
    case 'image':
      if (backgroundControls.value.image) {
        styles.backgroundImage = `url(${backgroundControls.value.image})`;
        styles.backgroundSize = 'cover';
        styles.backgroundPosition = 'center';
      }
      break;
    case 'gradient-image':
      if (backgroundControls.value.image) {
        styles.backgroundImage = `linear-gradient(${backgroundControls.value.gradient.direction}, ${backgroundControls.value.gradient.colors.join(', ')}), url(${backgroundControls.value.image})`;
        styles.backgroundSize = 'cover';
        styles.backgroundPosition = 'center';
      }
      break;
  }
  styles.opacity = backgroundControls.value.opacity + '' || '1';

  return styles;
});

const onBackgroundImageUpload = (file: File) => {
  const reader = new FileReader();
  reader.onload = (e) => {
    if (e.target?.result) {
      backgroundControls.value.image = e.target.result as string;
      backgroundControls.value.type = 'image';
    }
  };
  reader.readAsDataURL(file);
};

const scaledDimensions = computed(() => {
  const maxWidth = window.innerWidth * 0.7;
  const maxHeight = window.innerHeight * 0.7;

  const originalWidth = actualDimensions.value?.width || 0;
  const originalHeight = actualDimensions.value?.height || 0;

  let scale = 1;

  if (originalWidth > maxWidth || originalHeight > maxHeight) {
    const widthScale = maxWidth / originalWidth;
    const heightScale = maxHeight / originalHeight;
    scale = Math.min(widthScale, heightScale);
  }

  return {
    width: Math.round(originalWidth * scale),
    height: Math.round(originalHeight * scale),
    scale,
  };
});

// Export at the design's real resolution instead of the on-screen preview
// size: modern-screenshot multiplies the canvas by `scale` and rasterizes the
// cloned DOM (text + full-res image sources) at that size.
const exportScale = computed(() => {
  const previewWidth = scaledDimensions.value.width;
  if (!previewWidth) return 1;
  return actualDimensions.value.width / previewWidth;
});

const editorContainer = ref<HTMLElement | null>(null);
const isOverflowing = ref(false);

onMounted(() => {
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const container = entry.target as HTMLElement;
      isOverflowing.value = container.scrollHeight > window.innerHeight;
    }
  });

  if (editorContainer.value) {
    observer.observe(editorContainer.value);
  }

  return () => observer.disconnect();
});

const updateActiveTextLayerId = (id: string | null) => {
  activeTextLayerId.value = id;
};
const updateAspectRatio = (ratio: keyof AspectRatios) => {
  aspectRatio.value = ratio;
};
const updateCustomSize = (size: { width: number; height: number }) => {
  customSize.width = size.width;
  customSize.height = size.height;
};
const updateTextControls = (value: TextLayer | undefined) => {
  textControls.value = value;
};
const updateSelectedFontCategory = (category: 'system' | 'google') => {
  selectedFontCategory.value = category;
};
const updateBackgroundControls = (controls: BackgroundControls) => {
  backgroundControls.value = controls;
};
const handleReset = () => emit('reset');

const selectedFont = computed<string | null>(() => {
  if (!activeTextLayer.value) return null;
  const currentFontFamily = activeTextLayer.value.fontFamily;
  if (selectedFontCategory.value === 'google') {
    const font = fontFamilies['google'].find((f: FontItem) =>
      f.family.includes(currentFontFamily),
    );
    return font ? `font-${font.cssClass}` : null;
  } else {
    const font = fontFamilies['system'].find((f: FontItem) =>
      f.family.includes(currentFontFamily),
    );
    return font ? `font-${font.cssClass}` : null;
  }
});

const MAX_IMAGE_SIZE = 3 * 1024 * 1024;
const MAX_DIMENSION = 2048;

const resizeImage = (
  image: HTMLImageElement,
  maxDimension: number,
): Promise<HTMLImageElement> => {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    let width = image.width;
    let height = image.height;

    if (width > height) {
      if (width > maxDimension) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      }
    } else {
      if (height > maxDimension) {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not get canvas context');

    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(image, 0, 0, width, height);
    ctx.restore();

    const resizedImage = new Image();
    resizedImage.src = canvas.toDataURL('image/png');

    resizedImage.onload = () => {
      resolve(resizedImage);
    };
  });
};

const optimizeImage = async (imageFile: File): Promise<HTMLImageElement> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const img = new Image();
      img.onload = async () => {
        const needsResize =
          img.width > MAX_DIMENSION ||
          img.height > MAX_DIMENSION ||
          imageFile.size > MAX_IMAGE_SIZE;

        resolve(needsResize ? await resizeImage(img, MAX_DIMENSION) : img);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(imageFile);
  });
};

const optimizedBaseImage = ref<HTMLImageElement | null>(null);
const optimizedOverlayImage = ref<HTMLImageElement | null>(null);

watch(
  () => props.baseImage,
  async (newImage) => {
    if (!newImage) {
      optimizedBaseImage.value = null;
      return;
    }

    try {
      if (newImage instanceof File) {
        optimizedBaseImage.value = await optimizeImage(newImage);
      } else {
        const needsResize =
          newImage.width > MAX_DIMENSION || newImage.height > MAX_DIMENSION;

        if (needsResize) {
          optimizedBaseImage.value = await resizeImage(newImage, MAX_DIMENSION);
        } else {
          optimizedBaseImage.value = newImage;
        }
      }
    } catch (error) {
      log.error({ message: 'Error optimizing base image', error: String(error) });
    }
  },
  { immediate: true },
);

watch(
  () => props.overlayImage,
  async (newImage) => {
    if (!newImage) {
      optimizedOverlayImage.value = null;
      return;
    }

    try {
      if (newImage instanceof File) {
        optimizedOverlayImage.value = await optimizeImage(newImage);
      } else {
        const needsResize =
          newImage.width > MAX_DIMENSION || newImage.height > MAX_DIMENSION;

        if (needsResize) {
          optimizedOverlayImage.value = await resizeImage(
            newImage,
            MAX_DIMENSION,
          );
        } else {
          optimizedOverlayImage.value = newImage;
        }
      }
    } catch (error) {
      log.error({ message: 'Error optimizing overlay image', error: String(error) });
    }
  },
  { immediate: true },
);

const isMobile = useMediaQuery('(max-width: 768px)');
const showTextControlModal = ref(false);

const { stylesByCategory, addCustomStyle, customStyles, baseImageStyles, overlayImageStyles } = useTextStyles();

const applyTextStyle = (style: TextStyle) => {
  if (textControls.value) {
    Object.assign(textControls.value, style.style);
  }
};

const saveCurrentAsCustomStyle = (name: string) => {
  if (textControls.value) {
    addCustomStyle({
      name,
      style: { ...textControls.value },
      category: 'custom',
    });
  }
};

const newStyleName = ref('');

useHead({
  link: [
    {
      rel: 'preconnect',
      href: 'https://fonts.googleapis.com',
    },
    {
      rel: 'preconnect',
      href: 'https://fonts.gstatic.com',
      crossorigin: 'anonymous',
    },
  ],
});
const { presets } = useImageFilterStyles();
const imageFilter = ref('none');
const updateShowTextControlModal = (value: boolean) => {
  showTextControlModal.value = value;
};
const updateImageFilter = (name: string) => {
  imageFilter.value = name;
};
const activePreset = computed(() => {
  return presets.value.find((preset) => preset.name === imageFilter.value);
});

const baseImageStyle = computed(() => {
  const styles: Record<string, string> = {
    opacity: baseImageStyles.value.opacity.toString(),
  };

  if (baseImageStyles.value.shadow.enabled) {
    styles.filter = `drop-shadow(${baseImageStyles.value.shadow.offsetX}px ${baseImageStyles.value.shadow.offsetY}px ${baseImageStyles.value.shadow.blur}px ${baseImageStyles.value.shadow.color})`;
  }

  if (baseImageStyles.value.position.objectPosition !== 'center') {
    styles.objectPosition = baseImageStyles.value.position.objectPosition;
  }

  if (baseImageStyles.value.position.transform !== 'none') {
    styles.transform = baseImageStyles.value.position.transform;
  }

  if (baseImageStyles.value.customFilter) {
    styles.filter = styles.filter
      ? `${styles.filter} ${baseImageStyles.value.customFilter}`
      : baseImageStyles.value.customFilter;
  }

  return styles;
});

const overlayImageStyle = computed(() => {
  const styles: Record<string, string> = {
    opacity: overlayImageStyles.value.opacity.toString(),
    filter: activePreset.value?.style || 'none',
  };

  if (overlayImageStyles.value.shadow.enabled) {
    styles.filter = `${styles.filter} drop-shadow(${overlayImageStyles.value.shadow.offsetX}px ${overlayImageStyles.value.shadow.offsetY}px ${overlayImageStyles.value.shadow.blur}px ${overlayImageStyles.value.shadow.color})`;
  }

  if (overlayImageStyles.value.position.objectPosition !== 'center') {
    styles.objectPosition = overlayImageStyles.value.position.objectPosition;
  }

  if (overlayImageStyles.value.position.transform !== 'none') {
    styles.transform = overlayImageStyles.value.position.transform;
  }

  if (overlayImageStyles.value.customFilter) {
    styles.filter = `${styles.filter} ${overlayImageStyles.value.customFilter}`;
  }

  return styles;
});

const editor = useTemplateRef('editor');

watch(() => props.activeLayer, (newLayer) => {
  if (newLayer && activeTextLayer.value) {
    Object.assign(activeTextLayer.value, newLayer);
  }
}, { deep: true });

watch(activeTextLayer, (newLayer) => {
  if (newLayer) {
    emit('update:activeLayer', newLayer);
  }
}, { deep: true });

watch(() => props.backgroundConfig, (newConfig) => {
  if (newConfig) {
    backgroundControls.value = newConfig;
  }
}, { deep: true });

watch(backgroundControls, (newConfig) => {
  emit('update:backgroundConfig', newConfig);
}, { deep: true });
</script>

<template>
  <div ref="editor" class="flex gap-4 justify-items-center justify-center  max-h-[80vh]">
    <div id="editor-container" ref="editorContainer" class="relative grid place-items-center overflow-hidden">
      <section
class=" relative transition-transform duration-200 overflow-hidden"
        :class="{ 'aspect-auto': aspectRatio === 'custom' || aspectRatio === 'image' }" :style="{
          width: `${scaledDimensions.width}px`,
          height: `${scaledDimensions.height}px`,
        }">
        <section class="absolute inset-0" :style="backgroundStyle" />


        <img
v-if="optimizedBaseImage" :src="optimizedBaseImage.src" :style="baseImageStyle"
          class="absolute inset-0 w-full h-full object-contain">

        <TextBehindImageTextLayer
v-for="layer in textLayers" :key="layer.id" :layer="layer"
          :editor-container="editorContainer" :is-active="activeTextLayerId === layer.id"
          :selected-font-class="selectedFont" @update:active-text-layer-id="updateActiveTextLayerId" />

        <img
v-if="optimizedOverlayImage" :src="optimizedOverlayImage.src" :style="overlayImageStyle"
          class="absolute inset-0 w-full h-full object-contain filter">
      </section>

    </div>
  </div>
  <TextBehindImageEditorControls
:is-overflowing="isOverflowing" :text-layers="textLayers"
    :active-text-layer-id="activeTextLayerId" :aspect-ratios="aspectRatios" :aspect-ratio="aspectRatio"
    :custom-size="customSize" :optimized-base-image="optimizedBaseImage"
    :actual-dimensions="actualDimensions || { width: 0, height: 0 }" :text-controls="textControls" :is-mobile="isMobile"
    :styles-by-category="stylesByCategory" :new-style-name="newStyleName" :custom-styles="customStyles"
    :selected-font-category="selectedFontCategory" :font-families="fontFamilies" :positions="positions"
    :active-position="activePosition" :background-controls="backgroundControls" :background-style="backgroundStyle"
    :optimized-overlay-image="optimizedOverlayImage" :selected-font="selectedFont" :is-exporting="isExporting"
    @add-text-layer="addTextLayer"
    @delete-text-layer="deleteTextLayer" @update:active-text-layer-id="updateActiveTextLayerId"
    @update:aspect-ratio="updateAspectRatio" @update:custom-size="updateCustomSize"
    @update:text-controls="updateTextControls" @update:selected-font-category="updateSelectedFontCategory"
    @update:background-controls="updateBackgroundControls" @download-canvas="downloadCanvas" @reset="handleReset"
    @update:show-text-control-modal="updateShowTextControlModal" @apply-text-style="applyTextStyle"
    @save-current-as-custom-style="saveCurrentAsCustomStyle" @handle-predefined-position="HandlePredefinedPosition"
    @on-background-image-upload="onBackgroundImageUpload" @apply-filter-by-name="updateImageFilter" />
  <div class="absolute top-2 right-2 text-xs text-muted-foreground">
    {{ t('original_size') }} {{ actualDimensions?.width }}x{{ actualDimensions?.height }}
    <br>
    {{ t('displayed_size') }} {{ scaledDimensions.width }}x{{ scaledDimensions.height }}
  </div>
</template>

<style scoped>
.aspect-ratio-box {
  position: relative;
  height: 0;
  overflow: hidden;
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
