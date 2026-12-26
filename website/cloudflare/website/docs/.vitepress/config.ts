import { defineConfig } from 'vitepress'
import { guideCatalog } from './guides'
import { writeKnowledge } from './knowledge'
import { hasMarkdown } from './ai-content'
import { tutorialSidebar } from './theme/reading'
import { community } from './theme/community'

const mount = (process.env.SITE_BASE || '/').trim().replace(/^\/+|\/+$/g, '')
if (mount && !/^[\w-]+(?:\/[\w-]+)*$/.test(mount)) throw new Error('SITE_BASE 应为站内路径')
const base = mount ? `/${mount}/` : '/'
const group = community(process.env.SITE_GROUP_NUMBER, process.env.SITE_GROUP_LINK)

export default defineConfig({
  title: 'AnxiPanel',
  description: '星露谷物语专用服务器 Web 管理面板 - 部署与使用文档',
  lang: 'zh-CN',
  base,
  lastUpdated: true,
  vite: {
    define: { __PUBLIC_COMMUNITY__: JSON.stringify(group) },
  },
  head: [
    ['link', { rel: 'icon', href: `${base}favicon.ico` }],
    ['link', { rel: 'describedby', type: 'text/plain', href: base + 'llms.txt', title: 'AnxiPanel 问答索引' }]
  ],
  async transformPageData(page) {
    if (hasMarkdown(page.relativePath)) {
      const head = page.frontmatter.head ??= []
      head.push(['link', { rel: 'alternate', type: 'text/markdown', href: base + page.relativePath }])
    }
    if (page.relativePath === 'index.md') {
      const guides = await guideCatalog()
      page.frontmatter.featured = ['start/mobile', 'manage/saves', 'fix/cabins'].map(slug => {
        const guide = guides.find(g => g.url === '/blog/' + slug + '.html')
        if (!guide) throw new Error('首页教程不存在 ' + slug)
        const { kind, cover, cardTitle, title } = guide.frontmatter
        return { kind, cover, title: cardTitle || title, url: guide.url }
      })
      return
    }
    if (!/^blog\/[^/]+\/[^/]+\.md$/.test(page.relativePath)) return
    const guides = await guideCatalog()
    const index = guides.findIndex(g => g.url === '/' + page.relativePath.replace(/\.md$/, '.html'))
    if (index < 0) return
    const link = (n: number) => guides[n]
      ? { text: guides[n].frontmatter.title, link: guides[n].url }
      : false
    page.frontmatter.prev ??= link(index - 1)
    page.frontmatter.next ??= link(index + 1)
  },
  async buildEnd({ outDir }) {
    const origin = new URL(process.env.SITE_ORIGIN || 'https://anxipanel.cc.cd').origin
    await writeKnowledge(outDir, origin + base, group.number)
  },
  themeConfig: {
    logo: '/logo.png',
    nav: [
      { text: '首页', link: '/' },
      { text: '快速上手', link: '/guide/getting-started' },
      { text: '常见问题', link: '/blog/', activeMatch: '^/(blog|faq)/' },
      {
        text: '使用手册',
        activeMatch: '^/(deploy|maintain|handbook|changelog)',
        items: [
          { text: '部署指南', link: '/deploy/requirements' },
          { text: '日常维护', link: '/maintain/update' },
          { text: '深度文档', link: '/handbook/' },
          { text: '更新日志', link: '/changelog' }
        ]
      },
      { text: '反馈中心', link: '/feedback/', activeMatch: '^/feedback/' }
    ],
    sidebar: {
      '/blog/': tutorialSidebar(),
      '/guide/': [
        {
          text: '新手指南',
          items: [
            { text: '快速上手', link: '/guide/getting-started' },
            { text: '服务器选择', link: '/guide/choose-server' },
            { text: '部署安装', link: '/guide/deploy' },
            { text: '首次进入面板', link: '/guide/first-login' }
          ]
        }
      ],
      '/deploy/': [
        {
          text: '部署',
          items: [
            { text: '系统要求', link: '/deploy/requirements' },
            { text: '一键脚本部署', link: '/deploy/quick-start' },
            { text: 'NAS 图形化部署（进阶）', link: '/deploy/nas' },
            { text: 'Windows + Docker Desktop', link: '/deploy/windows' },
            { text: '端口与安全组', link: '/deploy/ports' }
          ]
        }
      ],
      '/maintain/': [
        {
          text: '日常维护',
          items: [
            { text: '更新面板', link: '/maintain/update' },
            { text: '存档与备份', link: '/maintain/saves-backup' },
            { text: 'Mod 管理', link: '/maintain/mods' },
            { text: '面板管理与诊断', link: '/maintain/admin' },
            { text: '提交反馈指南', link: '/maintain/report-issue' }
          ]
        }
      ],
      '/handbook/': [
        {
          text: '深度文档',
          items: [
            { text: '总览', link: '/handbook/' },
            { text: '界面总览', link: '/handbook/ui' },
            { text: '账号与权限', link: '/handbook/accounts' },
            { text: '安装游戏', link: '/handbook/install' },
            { text: '服务器控制', link: '/handbook/server-control' },
            { text: '存档管理', link: '/handbook/saves' },
            { text: 'Mod 管理', link: '/handbook/mods' },
            { text: '玩家管理', link: '/handbook/players' },
            { text: '任务与日志', link: '/handbook/jobs-logs' },
            { text: '诊断与支持包', link: '/handbook/diagnostics' },
            { text: '面板设置', link: '/handbook/settings' }
          ]
        }
      ]
    },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: {
            buttonText: '全站搜索',
            buttonAriaLabel: '搜索文档和常见问题'
          },
          modal: {
            displayDetails: '显示详情',
            resetButtonTitle: '清除搜索',
            backButtonTitle: '关闭搜索',
            noResultsText: '没有找到相关内容',
            footer: {
              selectText: '选择',
              selectKeyAriaLabel: '回车',
              navigateText: '切换',
              navigateUpKeyAriaLabel: '向上',
              navigateDownKeyAriaLabel: '向下',
              closeText: '关闭',
              closeKeyAriaLabel: 'Esc'
            }
          }
        }
      }
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/AnXiYiZhi/stardew-server-anxi-panel' }
    ],
    outline: { label: '本页目录' },
    docFooter: { prev: '上一页', next: '下一页' },
    lastUpdatedText: '最后更新于',
    darkModeSwitchLabel: '主题模式',
    lightModeSwitchTitle: '切换为浅色主题',
    darkModeSwitchTitle: '切换为深色主题',
    sidebarMenuLabel: '文档菜单',
    returnToTopLabel: '返回顶部',
    skipToContentLabel: '跳到正文'
  }
})
