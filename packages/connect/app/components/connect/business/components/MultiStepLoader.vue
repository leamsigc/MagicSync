<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { onboardingLoaderMachine } from '#layers/BaseShared/shared/state-machines/ui'
import { useStateMachine } from '#layers/BaseShared/app/composables/useStateMachine'

export interface Step {
  text: string; // Display text for the step
  afterText?: string; // Text to show after step completion
  async?: boolean; // If true, waits for external trigger to proceed
  duration?: number; // Duration in ms before proceeding (default: 2000)
  action?: () => void; // Function to execute when step is active
}

interface Props {
  steps: Step[];
  loading?: boolean;
  defaultDuration?: number;
  preventClose?: boolean;
  /**
   * Externally-controlled step index (e.g. driven by backend progress events).
   * When set, internal timers are disabled. Passing steps.length marks all
   * steps complete.
   */
  activeStep?: number | null;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
  defaultDuration: 1500,
  preventClose: false,
  activeStep: null,
});

const emit = defineEmits<{
  "state-change": [number];
  complete: [];
  close: [];
}>();

const currentState = ref(0);
const stepStartTime = ref(Date.now());
/**
 * The loader's lifecycle. `currentState` stays a cursor (a step index); the
 * machine answers whether the run is idle, moving or finished, so
 * `isLastStepComplete` is no longer a flag that can disagree with the step.
 */
const flow = useStateMachine(onboardingLoaderMachine);
const isLastStepComplete = computed(() => flow.state.value === 'complete');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let currentTimer: any = null;

async function executeStepAction(step: Step) {
  if (typeof step.action === "function") {
    await step.action();
  }
}

async function proceedToNextStep() {
  const currentStep = props.steps[currentState.value];
  if (!currentStep) return;

  // Execute the current step's action
  await executeStepAction(currentStep);

  if (currentState.value < props.steps.length - 1) {
    currentState.value++;
    stepStartTime.value = Date.now();
    emit("state-change", currentState.value);
    processCurrentStep();
  } else {
    flow.send('COMPLETE');
    emit("complete");
  }
}

async function processCurrentStep() {
  if (currentTimer) {
    clearTimeout(currentTimer);
  }

  const currentStep = props.steps[currentState.value];
  if (!currentStep) return;

  const duration = currentStep.duration || props.defaultDuration;

  if (!currentStep.async) {
    currentTimer = setTimeout(() => {
      proceedToNextStep();
    }, duration);
  }
}

function close() {
  emit("close");
}

// Watch for externally-controlled step changes (backend-driven progress)
watch(
  () => props.activeStep,
  (step) => {
    if (step === null || step === undefined) return;
    if (currentTimer) {
      clearTimeout(currentTimer);
      currentTimer = null;
    }
    currentState.value = Math.max(0, Math.min(step, props.steps.length));
    flow.sync(currentState.value >= props.steps.length ? 'complete' : 'running');
  },
);

// Watch for changes in the async property
watch(
  () => props.steps[currentState.value]?.async,
  async (isAsync, oldIsAsync) => {
    // Only proceed if changing from async to non-async
    if (isAsync === false && oldIsAsync === true) {
      const currentStep = props.steps[currentState.value];
      if (!currentStep) return;

      const duration = currentStep.duration || props.defaultDuration;
      currentTimer = setTimeout(() => {
        proceedToNextStep();
      }, duration);
    }
  },
);

watch(
  () => props.loading,
  (newLoading) => {
    if (newLoading) {
      currentState.value = 0;
      stepStartTime.value = Date.now();
      flow.send('START');
      // In externally-controlled mode the backend advances the steps
      if (props.activeStep === null || props.activeStep === undefined) {
        processCurrentStep();
      }
    } else if (currentTimer) {
      clearTimeout(currentTimer);
    }
  },
);

onUnmounted(() => {
  if (currentTimer) {
    clearTimeout(currentTimer);
  }
});
</script>

<template>
  <Transition enter-active-class="transition-opacity duration-300" enter-from-class="opacity-0"
    enter-to-class="opacity-100" leave-active-class="transition-opacity duration-300" leave-from-class="opacity-100"
    leave-to-class="opacity-0">
    <div v-if="loading && steps.length > 0" class="flex w-full h-full items-center justify-center p-8 ">
      <div class="relative w-full grid grid-cols-1 content-center max-w-sm  overflow-hidden">
        <div class="relative grid grid-cols-1 content-center transform ">
          <div v-for="(step, index) in steps" :key="index">
            <div v-if="step" class="mb-4 flex items-center gap-4 text-left transition-all duration-300 ease-in-out"
              :style="{
                opacity:
                  index === currentState
                    ? 1
                    : Math.max(1 - Math.abs(index - currentState) * 0.2, 0),
                transform: `translateY(${index === currentState ? -(currentState * 50) : -(currentState * 50)
                  }px)`,
              }">
              <UIcon v-if="
                index < currentState ||
                (index === steps.length - 1 && index === currentState && isLastStepComplete)
              " name="i-heroicons-check-circle-solid" class="text-primary size-7 shrink-0" />
              <UIcon v-else-if="
                index === currentState && (!isLastStepComplete || index !== steps.length - 1)
              " name="i-heroicons-arrow-path" class="text-primary size-7 shrink-0 animate-spin" />
              <UIcon v-else name="i-heroicons-check-circle"
                class="size-7 shrink-0 text-black opacity-30 dark:text-white" />
              <div class="flex flex-col">
                <span class="text-lg font-medium text-black dark:text-white"
                  :class="[index > currentState && 'opacity-50']">
                  {{ step.text }}
                </span>
                <Transition enter-active-class="transition-all duration-300" enter-from-class="opacity-0 -translate-y-1"
                  enter-to-class="opacity-100 translate-y-0">
                  <span v-if="
                    step.afterText &&
                    (index < currentState ||
                      (index === steps.length - 1 &&
                        index === currentState &&
                        isLastStepComplete))
                  " class="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    {{ step.afterText }}
                  </span>
                </Transition>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>
