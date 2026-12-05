export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // 紫罗兰霓虹 + 橙黄：与首页视觉统一
        paper: '#2c1d4c',      // 页面底色
        page: '#2f1f52',       // 侧栏底色
        ink: '#ecebff',        // 正文
        soft: '#c8b9e6',       // 辅助文字
        faint: '#9d8cc2',      // 更弱的提示
        line: '#3b2b63',       // 弱边框
        rule: '#4a3778',
        accent: '#ffd24d',     // 橙黄（主高亮，同首页开始对话）
        accentSoft: '#f5c22f',
        warm: '#ffd24d',
        warmDeep: '#f5c22f',
        mark: '#ffd24d',
        moss: '#ffd24d',
        night: '#2c1d4c',

        // 旧页面语义色，全部映射到橙黄，避免蓝色残留
        cyan: '#ffd24d',
        lime: '#ffd24d',
        coral: '#ffd24d',
        deep: '#2c1d4c',
      },
      fontFamily: {
        // 赛璐璐风格：全部无衬线，标题用粗斜体
        read: ['"Inter"', 'ui-sans-serif', 'system-ui', '"PingFang SC"', 'sans-serif'],
        en: ['"Inter"', 'ui-sans-serif', 'system-ui', '"PingFang SC"', 'sans-serif'],
        ui: ['"Inter"', 'ui-sans-serif', 'system-ui', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        note: ['"Inter"', 'ui-sans-serif', 'system-ui', '"PingFang SC"', 'sans-serif'],
      },
      boxShadow: {
        // 弱化硬阴影：暗色界面里只留一层很浅的深影
        card: '0 1px 2px rgba(0, 0, 0, 0.35)',
        lift: '0 6px 18px rgba(0, 0, 0, 0.4)',
        tape: '0 2px 6px rgba(0, 0, 0, 0.3)',
      },
      borderRadius: {
        card: '10px',
      },
    },
  },
  plugins: [],
}
