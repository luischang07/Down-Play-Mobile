# Down-Play Mobile Theme Palettes

Down-Play Mobile supports **7 explicit themes** plus **System** auto-resolution (`light` or `dark` via `prefers-color-scheme`), defined in [`src/app/index.css`](../src/app/index.css) and resolved in [`src/shared/lib/theme.ts`](../src/shared/lib/theme.ts).

## 1. Dark (Default)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#0f111a` | Main workspace background |
| `--bg-sidebar` | `#0c0e16` | Navigation drawer background |
| `--bg-card` | `#151826` | Card / panel background |
| `--bg-card-subtle` | `#1b1f30` | Nested card / input surface |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | Card & control borders |
| `--text-primary` | `#f1f5f9` | Primary text |
| `--text-secondary` | `#94a3b8` | Muted / secondary text |
| `--accent-pink` | `#f43f5e` | Primary accent & selection |
| `--accent-pink-hover` | `#e11d48` | Primary hover / pressed accent |

## 2. Light (`.light-theme`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#f8fafc` | Main workspace background |
| `--bg-sidebar` | `#f1f5f9` | Navigation drawer background |
| `--bg-card` | `#ffffff` | Card / panel background |
| `--bg-card-subtle` | `#f1f5f9` | Nested card / input surface |
| `--border-subtle` | `rgba(15, 23, 42, 0.1)` | Card & control borders |
| `--text-primary` | `#0f172a` | Primary text |
| `--text-secondary` | `#475569` | Muted / secondary text |
| `--accent-pink` | `#e11d48` | Primary accent & selection |
| `--accent-pink-hover` | `#be123c` | Primary hover / pressed accent |

## 3. Ice Cream (`.light-theme.theme-icecream`)
Pastel mint, cream, butter yellow, and strawberry pink light palette.

| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#f5f3eb` | Cream workspace background |
| `--bg-sidebar` | `#e7f0eb` | Soft mint drawer surface |
| `--bg-card` | `#fcfbf7` | Warm ivory card background |
| `--bg-card-subtle` | `#f6f1dd` | Butter-cream subtle surface |
| `--border-subtle` | `rgba(88, 122, 108, 0.16)` | Sage-tinted border |
| `--text-primary` | `#222624` | Deep charcoal-sage text |
| `--text-secondary` | `#5a6660` | Muted sage text |
| `--accent-pink` | `#e38ca6` | Strawberry pink accent |
| `--accent-pink-hover` | `#d1728f` | Strawberry pink pressed state |
| `--accent-soft` | `rgba(227, 140, 166, 0.22)` | Tinted pink button/badge fill |
| `--accent-text` | `#a84262` | Accent text / icons |
| `--accent-text-light` | `#8f3150` | High-contrast text on soft pink |

## 4. OLED (`.theme-oled`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#000000` | Pure black workspace background |
| `--bg-sidebar` | `#000000` | Pure black drawer background |
| `--bg-card` | `#08080b` | Near-black card background |
| `--bg-card-subtle` | `#101015` | Subtle elevated surface |
| `--border-subtle` | `rgba(255, 255, 255, 0.09)` | Crisp hairline borders |
| `--text-primary` | `#fafafa` | Primary text |
| `--text-secondary` | `#8e95a5` | Muted text |
| `--accent-pink` | `#f43f5e` | Primary accent |

## 5. Midnight (`.theme-midnight`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#060913` | Deep navy workspace background |
| `--bg-sidebar` | `#04060d` | Midnight drawer background |
| `--bg-card` | `#0c1222` | Card background |
| `--bg-card-subtle` | `#111a30` | Nested subtle surface |
| `--border-subtle` | `rgba(56, 189, 248, 0.14)` | Sky-tinted borders |
| `--accent-pink` | `#06b6d4` | Cyan accent |
| `--accent-text` | `#22d3ee` | Accent text |

## 6. Forest (`.theme-forest`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#09110e` | Deep pine workspace background |
| `--bg-sidebar` | `#060c0a` | Forest drawer background |
| `--bg-card` | `#101d18` | Card background |
| `--bg-card-subtle` | `#162821` | Nested subtle surface |
| `--border-subtle` | `rgba(52, 211, 153, 0.14)` | Emerald-tinted borders |
| `--accent-pink` | `#10b981` | Emerald accent |
| `--accent-text` | `#34d399` | Accent text |

## 7. Amethyst (`.theme-amethyst`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-app` | `#110c1a` | Deep plum workspace background |
| `--bg-sidebar` | `#0b0812` | Amethyst drawer background |
| `--bg-card` | `#1a1228` | Card background |
| `--bg-card-subtle` | `#231936` | Nested subtle surface |
| `--border-subtle` | `rgba(167, 139, 250, 0.15)` | Violet-tinted borders |
| `--accent-pink` | `#8b5cf6` | Violet accent |
| `--accent-text` | `#a78bfa` | Accent text |
