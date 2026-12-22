<script lang="ts" setup>
import { useAppStore } from '@/store/modules/app'
import { useDesign } from '@/hooks/web/useDesign'

defineOptions({ name: 'LayoutRadioPicker' })

const { getPrefixCls } = useDesign()

const prefixCls = getPrefixCls('layout-radio-picker')

const appStore = useAppStore()

const layout = computed(() => appStore.getLayout)
</script>

<template>
  <div :class="prefixCls" class="flex flex-wrap space-x-14px">
    <div
      :class="[
        `${prefixCls}__classic`,
        'relative w-56px h-48px cursor-pointer bg-[var(--app-color-fill-secondary)]',
        {
          'is-acitve': layout === 'classic'
        }
      ]"
      @click="appStore.setLayout('classic')"
    ></div>
    <div
      :class="[
        `${prefixCls}__top-left`,
        'relative w-56px h-48px cursor-pointer bg-[var(--app-color-fill-secondary)]',
        {
          'is-acitve': layout === 'topLeft'
        }
      ]"
      @click="appStore.setLayout('topLeft')"
    ></div>
    <div
      :class="[
        `${prefixCls}__top`,
        'relative w-56px h-48px cursor-pointer bg-[var(--app-color-fill-secondary)]',
        {
          'is-acitve': layout === 'top'
        }
      ]"
      @click="appStore.setLayout('top')"
    ></div>
    <div
      :class="[
        `${prefixCls}__cut-menu`,
        'relative w-56px h-48px cursor-pointer bg-[var(--app-color-fill-secondary)]',
        {
          'is-acitve': layout === 'cutMenu'
        }
      ]"
      @click="appStore.setLayout('cutMenu')"
    >
      <div class="absolute left-[10%] top-0 h-full w-[33%] bg-[var(--app-color-fill-quaternary)]"></div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
$prefix-cls: #{$namespace}-layout-radio-picker;

.#{$prefix-cls} {
  &__classic {
    border: 2px solid var(--app-color-border);
    border-radius: var(--app-radius);

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 1;
      width: 33%;
      height: 100%;
      background-color: var(--app-color-primary);
      border-radius: var(--app-radius) 0 0 var(--app-radius);
      content: '';
    }

    &::after {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 25%;
      background-color: var(--app-color-bg-container);
      border-radius: var(--app-radius) var(--app-radius) 0;
      content: '';
    }
  }

  &__top-left {
    border: 2px solid var(--app-color-border);
    border-radius: var(--app-radius);

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 1;
      width: 100%;
      height: 33%;
      background-color: var(--app-color-primary);
      border-radius: var(--app-radius) var(--app-radius) 0 0;
      content: '';
    }

    &::after {
      position: absolute;
      top: 0;
      left: 0;
      width: 33%;
      height: 100%;
      background-color: var(--app-color-bg-container);
      border-radius: var(--app-radius) 0 0 var(--app-radius);
      content: '';
    }
  }

  &__top {
    border: 2px solid var(--app-color-border);
    border-radius: var(--app-radius);

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 1;
      width: 100%;
      height: 33%;
      background-color: var(--app-color-primary);
      border-radius: var(--app-radius) var(--app-radius) 0 0;
      content: '';
    }
  }

  &__cut-menu {
    border: 2px solid var(--app-color-border);
    border-radius: var(--app-radius);

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 1;
      width: 100%;
      height: 33%;
      background-color: var(--app-color-primary);
      border-radius: var(--app-radius) var(--app-radius) 0 0;
      content: '';
    }

    &::after {
      position: absolute;
      top: 0;
      left: 0;
      width: 10%;
      height: 100%;
      background-color: var(--app-color-bg-container);
      border-radius: var(--app-radius) 0 0 var(--app-radius);
      content: '';
    }
  }

  .is-acitve {
    border-color: var(--app-color-primary);
  }
}
</style>
