<template>
  <IFrame :src="dashboardUrl" />
</template>

<script setup lang="ts">
import { IFrame } from '@/components/IFrame'

defineOptions({ name: 'DataCollectionCapacity' })

const dashboardUrl =
  'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=8b067c52-6b4b-4122-8583-3c9d3861fa4a&accessTicket=5bf3dda7-6fb8-49d0-b13a-50a345e9f4bd&dd_orientation=auto'
</script>
