<template>
  <IFrame :src="dashboardUrl" />
</template>

<script setup lang="ts">
import { IFrame } from '@/components/IFrame'

defineOptions({ name: 'ClipAssetAnalysis' })

const dashboardUrl =
  'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=e63b1c6f-262c-4c59-abb5-afc17ac5bc14&accessTicket=8b64f0da-c6a6-4a48-9866-8afeae87b910&dd_orientation=auto'
</script>
