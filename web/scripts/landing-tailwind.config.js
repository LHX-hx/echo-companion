/**
 * 落地页(landing-cel.html)专用的 Tailwind 编译配置。
 *
 * 落地页是 public/ 下的独立 HTML,不走 Vite 主构建,所以单独编译一次,
 * 把产物内联进 HTML 的第一个 <style>(替换占位注释 __TAILWIND_CSS__),
 * 替代原来的 cdn.tailwindcss.com 运行时脚本。
 *
 * 重新生成(web 目录下执行):
 *   npx tailwindcss -c scripts/landing-tailwind.config.js -i scripts/_landing-in.css -o _landing-out.css --minify
 * 然后把 _landing-out.css 的内容粘进 landing-cel.html 的占位处,临时文件即可删除。
 */
export default {
  content: ['./public/landing-cel.html'],
  theme: {
    extend: {},
  },
  corePlugins: {
    // 落地页没有表单,不需要 forms 插件
    forms: false,
  },
}
