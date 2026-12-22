<template>
  <IFrame :src="dashboardUrl" />
</template>

<script setup lang="ts">
import { IFrame } from '@/components/IFrame'

defineOptions({ name: 'TagAnalysis' })

const dashboardUrl =
  'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=3568d0ca-c3f7-4885-bace-90ea8f38e585&accessTicket=c867723a-b090-44ed-b460-ef62fae72191&dd_orientation=auto&qbi_version_param=1'
</script>
