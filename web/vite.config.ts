import { defineConfig, type PluginOption } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * PWA 开关。
 *
 * 为什么默认关掉：Service Worker 会缓存旧的前端代码，导致
 * 「改了代码却还在跑旧版」——最典型的就是「明明关掉了自动朗读
 * 却还在响」，排查时浪费了大量时间。
 *
 * 自用/开发阶段关掉它，永远拿最新代码。
 * 要正式发布（需要「添加到主屏幕」离线可用）时，把下面改成 true，
 * 同时把 index.html 里的 SW_VERSION 一起改，强制用户清一次缓存。
 */
const ENABLE_PWA = false

const plugins: PluginOption[] = [vue()]
if (ENABLE_PWA) {
  plugins.push(
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        navigateFallback: null,
        globPatterns: ['**/*.{png,svg,ico,woff2}'],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /\/pet\/.*\.png$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pet-images',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: /\/api\/.*/,
            handler: 'NetworkOnly',
          },
        ],
      },
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Echo 语伴',
        short_name: 'Echo',
        description: '一个记得你、会等你、你来了会高兴的英语搭子。',
        theme_color: '#070A14',
        background_color: '#070A14',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    })
  )
}

export default defineConfig({
  plugins,
  server: {
    // 5173 被荣耀笔记本的系统代理 HnDocManagerJSServe.exe 抢占过（2026-11-29），
    // 固定用 5175 避开
    port: 5175,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
    },
    watch: {
      /**
       * 忽略编辑器的临时保存文件。
       *
       * 有些编辑器保存时会先写 xxx.tmpdir/xxx.tmp 再改名，
       * 这个临时目录被锁住时 chokidar 会抛 EBUSY，直接把 dev server 干掉。
       */
      ignored: [
        '**/*.tmpdir/**',
        '**/*.tmp',
        '**/.*.tmpdir/**',
        '**/.~*',
        '**/*.swp',
      ],
    },
  },
})
