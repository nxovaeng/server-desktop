<template>
  <!-- CDN 侧清单按前置模式切换：stream 时 xray 终结 TLS、443 独占；
       http 时 nginx 终结 TLS 与站点共用 443，Bypass 只需盖节点 path。 -->
  <n-alert type="info" :show-icon="false" class="w-full">
    <ul class="list-disc pl-4 text-xs space-y-0.5">
      <li>域名开橙云（Proxied）</li>
      <li v-if="isHttp">
        开启 HTTP/2 to origin（回源 HTTP/2）：Cloudflare Speed &gt; Settings &gt; Protocol
        Optimization，免费版默认开
      </li>
      <li v-else>开启 HTTP/2 to origin（回源 HTTP/2）</li>
      <li v-if="transport === 'grpc'">开启 gRPC（Network → gRPC）</li>
      <template v-if="isHttp">
        <li v-if="transport === 'xhttp'">
          Cache Rules 只按节点 path（/x/ 前缀）匹配设为 Bypass 禁缓存；同域名可挂站点，
          站点/订阅/API 等其他 path 不受影响、不用 Bypass
        </li>
        <li v-else>
          Cache Rules 只按节点 path 前缀设为 Bypass 禁缓存；同域名可挂站点，
          站点/订阅/API 等其他 path 不受影响、不用 Bypass
        </li>
        <li>nginx 终结 TLS：证书续期后 reload nginx 即可生效，不用重启 xray</li>
      </template>
      <template v-else>
        <li v-if="transport === 'xhttp'">Cache Rules 按 /x/ 前缀匹配设为 Bypass 禁缓存（xhttp path 固定 /x/ 前缀）</li>
        <li v-else>路径前缀缓存规则设为 Bypass（Cache Rules）</li>
      </template>
      <li>回源 SNI / Host 用上方关联域名（端点只变连接地址，不改 SNI/Host/路径）</li>
    </ul>
  </n-alert>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    transport?: string
    // 全局前置模式 front_mode；未知/旧后端按 stream
    frontMode?: string
  }>(),
  { transport: '', frontMode: 'stream' }
)

const isHttp = computed(() => props.frontMode === 'http')
</script>
