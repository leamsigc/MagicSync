import type { NavigationMenuItem } from '@nuxt/ui'
import menu from '../layouts/dashboard/Menu.json'
import { useBusinessManager } from '#layers/BaseShared/app/composables/useBusinessManager'

/**
 * Composable for dashboard navigation links
 * Organised for business owners: daily actions first,
 * then content creation, then one-time setup.
 *
 * @author Reflect-Media <reflect.media GmbH>
 * @version 0.0.2
 */
export const useDashboardNavigation = () => {
  const { locale, t } = useI18n()
  const route = useRoute()
  const localePath = useLocalePath()
  const { user } = UseUser()

  const menuItems = computed(() => menu[locale.value] || {})

  const isAdmin = computed(() => user.value?.role === 'admin')

  // The active business is a single global `useState('business:id')` populated
  // by `connect`'s 03.business-check.global.ts middleware and already consumed
  // by BusinessSwitcher.vue — reuse it rather than resolving a second time.
  const { activeBusinessId } = useBusinessManager()

  // Business-scoped children. The content board link needs an id in the path,
  // so it is omitted entirely when no business is active instead of rendering
  // a broken `/app/business/undefined/content`.
  const businessChildren = (m: typeof menu.en): NavigationMenuItem[] => {
    const businessId = activeBusinessId.value
    const contentLink: NavigationMenuItem[] = businessId
      ? [{ label: m.menu.content, to: `/app/business/${businessId}/content`, icon: 'i-lucide-file-text' }]
      : []

    return [
      {
        label: m.menu.allBusinesses,
        to: '/app/business',
        icon: 'i-lucide-list'
      },
      ...contentLink,
      {
        label: m.menu.switchBusiness,
        to: '/app/home',
        icon: 'i-lucide-repeat'
      }
    ]
  }

  // Livestream pages: the hub, the public streamer directory/map, and the
  // active business's fan page, places and remote monitor. Business-scoped
  // links fall back to the business selector when no business is active so a
  // click never lands on `/app/business/undefined/...`.
  const liveChildren = (m: typeof menu.en): NavigationMenuItem[] => {
    const businessId = activeBusinessId.value
    const businessLive = (segment: string) =>
      businessId ? `/app/business/${businessId}/live/${segment}` : '/app/business'
    return [
      {
        label: m.menu.livestreamExplore,
        to: '/app/live',
        icon: 'i-lucide-radio-tower'
      },
      {
        label: m.menu.livestreamDirectory,
        to: '/livestreamers',
        icon: 'i-lucide-users'
      },
      {
        label: m.menu.livestreamMap,
        to: '/live-map',
        icon: 'i-lucide-map'
      },
      {
        label: m.menu.livestreamFanPage,
        to: businessLive('fan'),
        icon: 'i-lucide-star'
      },
      {
        label: m.menu.livestreamPlaces,
        to: businessLive('places'),
        icon: 'i-lucide-map-pin'
      },
      {
        label: m.menu.livestreamRemote,
        to: businessLive('remote'),
        icon: 'i-lucide-monitor'
      }
    ]
  }

  const navigationLinks = computed<NavigationMenuItem[]>(() => {
    const m = menuItems.value

    const links: NavigationMenuItem[] = [
      // ── Daily ──────────────────────────────────────────────
      {
        label: m.menu.dashboard,
        icon: 'i-lucide-home',
        to: '/app',
        active: route.path === '/app'
      },
      {
        label: m.menu.calendar,
        icon: 'i-lucide-calendar',
        to: '/app/calendar',
        active: route.path.includes('/app/calendar'),
        children: [
          {
            label: m.menu.month,
            to: '/app/calendar',
            icon: 'i-lucide-calendar'
          },
          {
            label: m.menu.weeks,
            to: '/app/calendar/weeks',
            icon: 'i-lucide-calendar-range'
          },
          {
            label: m.menu.day,
            to: '/app/calendar/day',
            icon: 'i-lucide-calendar-days'
          }
        ]
      },
      {
        label: m.menu.posts,
        icon: 'i-lucide-pen-line',
        to: '/app/posts',
        active: route.path.startsWith('/app/posts') || route.path.startsWith('/app/bulk-scheduler'),
        defaultOpen: false,
        children: [
          {
            label: m.menu.new,
            to: '/app/posts/new',
            icon: 'i-lucide-plus'
          },
          {
            label: m.menu.allPosts,
            to: '/app/posts',
            icon: 'i-lucide-list'
          },
          {
            label: m.menu.feed,
            to: '/app/posts/feeds',
            icon: 'i-lucide-messages-square'
          },
          {
            label: m.menu.autoRepost,
            to: '/app/posts/auto-repost',
            icon: 'i-lucide-repeat-2'
          },
          {
            label: m.menu.bulkCreate,
            to: '/app/bulk-scheduler',
            icon: 'i-lucide-layers'
          }
        ]
      },

      {
        label: m.menu.inbox,
        icon: 'i-lucide-inbox',
        to: '/app/inbox',
        active: route.path.startsWith('/app/inbox')
      },
      {
        label: m.menu.grow,
        icon: 'i-lucide-trending-up',
        to: '/app/grow',
        active: route.path.startsWith('/app/grow')
      },
      {
        label: m.menu.autoReply || 'Auto-Reply',
        icon: 'i-lucide-message-circle-heart',
        to: '/app/auto-reply',
        active: route.path.startsWith('/app/auto-reply')
      },
      {
        label: m.menu.chat,
        icon: 'i-lucide-message-square',
        to: '/app/chat',
        active: route.path.startsWith('/app/chat')
      },
      {
        label: m.menu.livestream,
        icon: 'i-lucide-radio',
        to: '/app/live',
        active: route.path.startsWith('/app/live')
          || (route.path.startsWith('/app/business') && route.path.includes('/live/')),
        defaultOpen: false,
        children: liveChildren(m)
      },

      // ── Content ────────────────────────────────────────────
      { type: 'label', label: m.menu.sectionContent },
      {
        label: m.menu.toolbox,
        icon: 'i-lucide-wrench',
        to: '/app/toolbox',
        active: route.path.startsWith('/app/toolbox')
      },
      {
        label: m.menu.media,
        icon: 'i-lucide-image',
        to: '/app/media',
        active: route.path.startsWith('/app/media'),
        children: [
          {
            label: m.menu.upload,
            to: '/app/media/upload',
            icon: 'i-lucide-upload'
          },
          {
            label: m.menu.all,
            to: '/app/media',
            icon: 'i-lucide-images'
          },
          {
            label: m.menu.editImage,
            to: '/tools/image-editor',
            icon: 'i-lucide-pencil'
          }
        ]
      },
      {
        label: m.menu.tools,
        icon: 'i-lucide-sparkles',
        to: '/app/tools',
        active: route.path.startsWith('/app/tools') || route.path.startsWith('/tools'),
        children: [
          {
            label: m.menu.aitools,
            to: '/app/tools/content-split',
            icon: 'i-lucide-recycle'
          },
          {
            label: m.menu.videoCropper,
            to: '/app/tools/video-cropper',
            icon: 'i-lucide-crop'
          },
          {
            label: m.menu.textToAudio,
            to: '/app/tools/text-to-speech',
            icon: 'i-lucide-volume-2'
          },
          {
            label: m.menu.growthStrategies,
            to: '/app/tools/growth-stratergy',
            icon: 'i-lucide-trending-up'
          },
          {
            label: m.menu.aiToolsData,
            to: '/app/ai-tools/knowledge',
            icon: 'i-lucide-folder-open'
          },
          {
            label: m.menu.aiToolsSkills,
            to: '/app/ai-tools/skills',
            icon: 'i-lucide-blocks'
          },
          {
            label: m.menu.agents,
            to: '/app/ai-tools/agents',
            icon: 'i-lucide-bot'
          },
          {
            label: m.menu.aiToolsTools,
            to: '/app/ai-tools/tools',
            icon: 'i-lucide-hammer'
          }
        ]
      },

      // ── Setup ──────────────────────────────────────────────
      { type: 'label', label: m.menu.sectionSetup },
      {
        label: m.menu.connectAccounts,
        icon: 'i-lucide-plug',
        to: '/app/integrations',
        active: route.path.startsWith('/app/integrations'),
        children: [
          {
            label: m.menu.active,
            to: '/app/integrations/active',
            icon: 'i-lucide-check-circle'
          },
          {
            label: m.menu.providers,
            to: '/app/integrations',
            icon: 'i-lucide-grid-2x2'
          }
        ]
      },
      {
        label: m.menu.business,
        icon: 'i-lucide-building-2',
        to: '/app/business',
        active: route.path.startsWith('/app/business') || route.path === '/app/home',
        children: businessChildren(m)
      },

      // ── Settings ───────────────────────────────────────────
      { type: 'label', label: m.menu.settings },
      {
        label: m.menu.templates,
        icon: 'i-lucide-layout-template',
        to: '/app/templates',
        active: route.path.startsWith('/app/templates'),
        children: [
          {
            label: m.menu.all,
            to: '/app/templates',
            icon: 'i-lucide-images'
          },
          {
            label: m.menu.chat,
            to: '/app/templates/chat',
            icon: 'i-lucide-message-square'
          },
          {
            label: m.menu.email,
            to: '/app/templates/email',
            icon: 'i-lucide-mail'
          },
          {
            label: m.menu.image,
            to: '/app/templates/images',
            icon: 'i-lucide-image'
          },
          {
            label: m.menu.variables,
            to: '/app/templates/variables',
            icon: 'i-lucide-variable'
          }
        ]
      },
      {
        label: m.menu.profile,
        icon: 'i-lucide-user',
        to: '/app/profile',
        active: route.path.startsWith('/app/profile')
      },
      {
        label: m.userNav.billing,
        icon: 'i-lucide-credit-card',
        to: '/app/billing',
        active: route.path.startsWith('/app/billing')
      },
      {
        label: m.menu.notification,
        icon: 'i-lucide-bell',
        to: '/app/notifications',
        active: route.path.startsWith('/app/notifications')
      },
      {
        label: m.menu.apiKeys,
        icon: 'i-lucide-key',
        to: '/app/keys',
        active: route.path.startsWith('/app/keys')
      }
    ]

    if (isAdmin.value) {
      links.push(
        { type: 'label', label: m.menu.adminSection },
        {
          label: m.menu.admin,
          icon: 'i-lucide-shield',
          to: '/app/admin',
          active: route.path.startsWith('/app/admin'),
          children: [
            {
              label: m.menu.admin,
              to: '/app/admin',
              icon: 'i-lucide-gauge'
            },
            {
              label: m.menu.users,
              to: '/app/admin/users',
              icon: 'i-lucide-users'
            },
            {
              label: m.menu.businesses,
              to: '/app/admin/businesses',
              icon: 'i-lucide-building-2'
            },
            {
              label: m.menu.integrations,
              to: '/app/admin/integrations',
              icon: 'i-lucide-plug'
            },
            {
              label: m.menu.auditLog,
              to: '/app/admin/audit',
              icon: 'i-lucide-scroll-text'
            },
            {
              label: m.menu.announcements,
              to: '/app/admin/announcements',
              icon: 'i-lucide-megaphone'
            },
            {
              label: m.menu.feedback,
              to: '/app/admin/feedbacks',
              icon: 'i-lucide-message-square-heart'
            },
            {
              label: m.menu.posts,
              to: '/app/admin/posts',
              icon: 'i-lucide-clipboard-list'
            },
            {
              label: m.menu.dataBrowser,
              to: '/app/admin/data',
              icon: 'i-lucide-database'
            }
          ]
        }
      )
    }

    return localize(links)
  })

  /**
   * Prefixes every dashboard target with the active locale. With
   * `prefix_except_default`, a bare `/app/...` resolves to the default locale,
   * so clicking through the sidebar silently reset German/French/Spanish
   * sessions to English. Already-prefixed targets pass through untouched, and
   * non-string targets are left alone. Generic so both menu shapes keep their
   * exact item types.
   */
  function localize<T extends { to?: unknown; children?: T[] }>(items: T[]): T[] {
    return items.map(item => ({
      ...item,
      ...(typeof item.to === 'string' && item.to.startsWith('/app') ? { to: localePath(item.to) } : {}),
      ...(item.children ? { children: localize(item.children) } : {}),
    }))
  }

  const currentPageTitle = computed<string>(() => {
    const findLabel = (items: NavigationMenuItem[]): string | null => {
      for (const item of items) {
        if (item.type === 'label' || !item.to) continue
        const target = String(item.to)
        if (route.path === target) return item.label as string
        if (route.path.startsWith(`${target}/`)) return item.label as string
        if (item.children) {
          const child = item.children.find(c => c.to && (route.path === String(c.to) || route.path.startsWith(`${String(c.to)}/`)))
          if (child) return child.label as string
        }
      }
      return null
    }
    return findLabel(navigationLinks.value) ?? 'MagicSync'
  })

  // Composables live at setup scope: calling UseUser() or useColorMode()
  // inside the computed below re-subscribed to $sessionSignal on every
  // recompute and leaked a listener per evaluation.
  const colorMode = useColorMode()
  const { signOut, user: navUser } = UseUser()

  const handleSignOut = async () => {
    await signOut({ redirectTo: '/' })
  }

  const setAppearance = (mode: string) => {
    if (mode === 'system') {
      colorMode.preference = 'system'
    } else {
      colorMode.value = mode
    }
  }

  const userMenuItems = computed(() => {
    const menuData = menuItems.value
    const user = navUser

    return [
      [
        {
          label: user.value?.name || 'User',
          email: user.value?.email || 'user@email',
          avatar: {
            src: user.value?.image || "https://avatars.githubusercontent.com/u/23272293?s=96&v=4",
            alt: user.value?.name || 'Avatar'
          },
          slot: 'account',
          disabled: true
        }
      ],
      [
        {
          label: menuData.userNav.profile,
          icon: 'i-heroicons-user',
          to: '/app/profile'
        },
        {
          label: menuData.userNav.billing,
          icon: 'i-heroicons-credit-card',
          to: '/app/billing'
        },
        {
          label: menuData.menu.apiKeys,
          icon: 'i-heroicons-key',
          to: '/app/keys'
        },
        {
          label: menuData.menu.notification,
          icon: 'i-heroicons-bell',
          to: '/app/notifications'
        }
      ],
      [
        {
          label: menuData.menu.business,
          icon: 'i-heroicons-building-office-2',
          to: '/app/business'
        },
        {
          label: menuData.menu.integrations,
          icon: 'i-heroicons-link',
          to: '/app/integrations'
        },
        {
          label: menuData.userNav.templateGallery,
          icon: 'i-heroicons-squares-2x2',
          to: '/app/templates'
        }
      ],
      [
        {
          label: menuData.userNav.appearance,
          icon: 'i-heroicons-eye',
          children: [
            {
              label: menuData.userNav.lightMode,
              icon: 'i-heroicons-sun',
              onSelect: () => setAppearance('light')
            },
            {
              label: menuData.userNav.darkMode,
              icon: 'i-heroicons-moon',
              onSelect: () => setAppearance('dark')
            },
            {
              label: menuData.userNav.systemPreference,
              icon: 'i-heroicons-computer-desktop',
              onSelect: () => setAppearance('system')
            }
          ]
        },
        {
          label: menuData.userNav.github,
          icon: 'i-heroicons-mark-github',
          to: 'https://github.com/leamsigc/magicsync',
          target: '_blank'
        }
      ],
      [
        {
          label: menuData.userNav.logout,
          icon: 'i-heroicons-arrow-right-on-rectangle',
          onSelect: handleSignOut
        }
      ]
    ].map(group => localize(group))
  })

  return {
    navigationLinks,
    currentPageTitle,
    userMenuItems,
    t
  }
}
