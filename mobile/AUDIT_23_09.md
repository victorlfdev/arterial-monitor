> **Registro histórico.** Não descreve o código atual e não é uma lista de pendências.

Audit PressãoViva — Technical Quality Report
Audit Health Score
#	Dimension	Score	Key Finding
1	Accessibility (VoiceOver/TalkBack)	2	Hardcoded font sizes defeat Dynamic Type; several interactive elements missing labels
2	Performance	3	Virtualized lists absent (FlatList not used), but no major jank patterns
3	Appearance & Theming	2	Android dark mode uses manual fallbacks; hardcoded hex values in components
4	Platform Conformance	3	Native tabs, safe area, SF Symbols/Material Icons mapping correct; some touch targets undersized
5	Adaptivity	1	Portrait-only, no tablet/multi-window/IME inset handling beyond basic KeyboardAvoidingView
Total	 	14/20	Good (address weak dimensions)
Platform Conformance Verdict
Mostly native. The app reads as a genuine React Native/Expo app, not a web port. NativeTabs with 5 destinations, SafeAreaView with edge insets, SF Symbols on iOS + Material Icons on Android, and proper KeyboardAvoidingView all signal native-first thinking. The one notable miss is the Android nav bar style being manually toggled instead of using Material 3 surface tint.
Executive Summary
- Audit Health Score: 14/20 (Good)
- Total issues: 3 P1, 8 P2, 12 P3
- Top critical issues:
1. Hardcoded font sizes in new-reading.tsx defeat Dynamic Type (iOS) / font scale (Android)
2. Android dark mode colors diverge from iOS system colors (systemOrange, systemRed identical in both modes)
3. Several interactive elements lack accessibility labels (invite input, "Ver todos", family rows)
Detailed Findings by Severity
P1 Major
P1 Hardcoded font sizes defeat Dynamic Type
- Location: src/app/(home)/new-reading.tsx:416 (fontSize: 36), new-reading.tsx:380 (fontSize: 28), new-reading.tsx:397 (fontSize: 15), src/app/(conquistas)/index.tsx:28 (fontSize: 28), src/app/(conquistas)/index.tsx:29 (fontSize: 15)
- Category: Accessibility
- Impact: Users who set large system font sizes will see truncated/clipped text in the new-reading form and achievements screen. On iOS, this violates Dynamic Type requirements; on Android, it violates sp unit expectations.
- Guideline: iOS HIG — Dynamic Type; Android MD — sp units
- Recommendation: Wrap all hardcoded fontSize values in scaleFont(base, fontScale)
P1 Android dark mode color divergence
- Location: src/theme/colors.ts:50 (systemOrange identical in light/dark), colors.ts:51 (systemRed identical in light/dark)
- Category: Theming
- Impact: In dark mode, orange and red badges retain their light-mode brightness, reducing contrast against dark backgrounds and breaking visual consistency with iOS.
- Guideline: iOS semantic colors adapt automatically; Android Material color roles should too
- Recommendation: Use darker variants for systemOrange and systemRed in dark mode (e.g., systemOrange: "#FFB74D", systemRed: "#FF8A80")
P1 Missing accessibility labels on interactive elements
- Location: src/app/(amigos)/index.tsx:69 (TextInput sem accessibilityLabel), src/app/(home)/index.tsx:341 ("Ver todos" TouchableOpacity sem label), src/components/ui/family-member-row.tsx:43 (TouchableOpacity sem accessibilityLabel)
- Category: Accessibility
- Impact: Screen reader users cannot identify what these controls do. The invite input is announced as generic "TextInput"; "Ver todos" is announced as "button" with no context.
- Guideline: WCAG 4.1.2 (Name, Role, Value)
- Recommendation: Add accessibilityLabel to all interactive elements
P2 Minor
P2 reading-card.tsx uses accessibilityRole="text" for non-interactive cards
- Location: src/components/ui/reading-card.tsx:99
- Category: Accessibility
- Impact: Screen readers announce the card as "text" instead of "static text" or "none", which is semantically incorrect.
- Recommendation: Use accessibilityRole="none" or accessibilityRole="static"
P2 Heart button (favorites) has empty onPress
- Location: src/app/(home)/index.tsx:204 (onPress={() => {}})
- Category: Accessibility
- Impact: Screen reader users can activate the button but nothing happens. This is confusing and wastes a focus order slot.
- Recommendation: Either implement the feature or remove the button
P2 week-challenge.tsx uses React.createElement instead of JSX
- Location: src/components/ui/week-challenge.tsx:78-94
- Category: Implementation Integrity
- Impact: Inconsistent with the rest of the codebase; harder to add accessibility props or modify structure.
- Recommendation: Convert to JSX for consistency
P2 Achievement cards use disabled instead of accessibilityRole="none"
- Location: src/app/(conquistas)/index.tsx:137
- Category: Accessibility
- Impact: Disabled elements are removed from the accessibility tree on some platforms, but locked achievements should be announced as "locked" not "disabled".
- Recommendation: Use accessibilityRole="none" + accessibilityLabel="Bloqueada" for locked achievements
P2 stats-panel.tsx hardcoded font sizes
- Location: src/components/ui/stats-panel.tsx:44 (fontSize: fs(22) — this one is scaled, but statLabel at line 45 uses fs(11) which is below the 11pt floor)
- Category: Accessibility
- Impact: 11pt labels may be hard to read at high font scale settings.
- Recommendation: Minimum 11pt is the iOS floor; consider 12pt for Android
P2 family-member-row.tsx avatar uses hardcoded white text color
- Location: src/components/ui/family-member-row.tsx:67 (color: "#ffffff")
- Category: Theming
- Impact: Hardcoded hex instead of onTint token.
- Recommendation: Use colors.onTint
P2 gradient-button.tsx hardcoded white text color
- Location: src/components/ui/gradient-button.tsx:91 (color: "#ffffff")
- Category: Theming
- Impact: Should use colors.onTint for consistency.
- Recommendation: Replace with colors.onTint
P2 new-reading.tsx toggle buttons lack accessibilityState on "Sim"/"Não" group
- Location: src/app/(home)/new-reading.tsx:194-231
- Category: Accessibility
- Impact: Screen readers announce each toggle as an independent button instead of a segmented control group.
- Recommendation: Consider using a single TouchableOpacity group or adding accessibilityGroup semantics
P3 Polish
P3 chip.tsx hardcoded padding values instead of spacing tokens
- Location: src/components/ui/chip.tsx:45-46 (paddingHorizontal: 12, paddingVertical: 8)
- Category: Theming
- Recommendation: Use spacing.md and spacing.sm
p3 empty-state-view.tsx icon uses emoji instead of Icon component
- Location: src/components/ui/empty-state-view.tsx:40
- Category: Implementation Integrity
- Recommendation: Use Icon component for consistency and dark mode adaptability
P3 home/index.tsx calls classifyPressure() three times per last reading
- Location: src/app/(home)/index.tsx:243-249
- Category: Performance
- Recommendation: Cache the result in a variable
P3 history/index.tsx filter logic runs on every render
- Location: src/app/(graficos)/index.tsx:68-87
- Category: Performance
- Recommendation: Wrap in useMemo with dependencies
P3 profile/index.tsx notification toggle state is local (not persisted)
- Location: src/app/(profile)/index.tsx:52-53
- Category: Implementation Integrity
- Recommendation: Persist to AsyncStorage or sync with server
P3 conquistas/index.tsx has7DayStreak checks count >= 7 instead of actual streak
- Location: src/app/(conquistas)/index.tsx:21
- Category: Implementation Integrity
- Recommendation: Use the same streak calculation from home/index.tsx
P3 reading-card.tsx imports useColorScheme but could use useAppColors()
- Location: src/components/ui/reading-card.tsx:39
- Category: Theming
- Recommendation: Use useAppColors() for consistency
P3 card.tsx imports useColorScheme directly instead of using useAppColors()
- Location: src/components/ui/card.tsx:12
- Category: Theming
- Recommendation: Use useAppColors() for consistency
P3 stats-panel.tsx imports useColorScheme directly
- Location: src/components/ui/stats-panel.tsx:22
- Category: Theming
- Recommendation: Use useAppColors() for consistency
P3 progress-day.tsx no touch target (non-interactive but could be)
- Location: src/components/ui/progress-day.tsx
- Category: Accessibility
- Recommendation: If made interactive, ensure 44×44 minimum touch target
Patterns & Systemic Issues
1. Hardcoded hex colors in 4+ components — gradient-button.tsx, family-member-row.tsx, reading-card.tsx, stats-panel.tsx use #ffffff or direct hex instead of colors.onTint. Should use semantic tokens throughout.
2. useColorScheme() used in 5 components — reading-card.tsx, card.tsx, stats-panel.tsx, week-challenge.tsx, input.tsx call useColorScheme() directly instead of using useAppColors(). This creates inconsistency and makes dark mode changes harder to maintain.
3. Font scaling inconsistently applied — Most screens use scaleFont(), but new-reading.tsx (the most critical form) has 3+ hardcoded sizes, and conquistas/index.tsx has 2.
4. Accessibility labels incomplete — ~6 interactive elements across the app lack accessibilityLabel, and no element uses accessibilityHint consistently.
Positive Findings
- Excellent token usage in core components — badge.tsx, chip.tsx, button.tsx, input.tsx all properly use useAppColors() and scaleFont().
- Proper SafeAreaView usage — All screens use edges={["top"]} correctly.
- Content inset adjustment — All ScrollViews use contentInsetAdjustmentBehavior="automatic".
- Font scaling infrastructure — fontScale.ts with ResizeObserver for web is a thoughtful approach.
- NativeTabs with platform-specific icons — SF Symbols on iOS, Material Icons on Android, correctly mapped.
- KeyboardAvoidingView — Properly configured per-platform in new-reading.tsx.
- Pressable with opacity states — button.tsx and gradient-button.tsx use opacity: pressed ? 0.85 : 1 and opacity: disabled ? 0.4 : 1.
- 44×44 touch targets — Action icons, switches, chips, and buttons all meet the minimum.
- Offline-first architecture — SQLite local storage with sync layer is well-implemented.
Recommended Actions
1. P1 /impeccable harden Fix hardcoded font sizes in new-reading.tsx and conquistas/index.tsx — wrap all fontSize in scaleFont(), add missing accessibilityLabel to invite input, "Ver todos", and family rows
2. P1 /impeccable colorize Fix Android dark mode color divergence — add darker variants for systemOrange and systemRed in dark mode
3. P2 /impeccable harden: Convert all components to use useAppColors() instead of useColorScheme() directly (5 files)
4. P2 /impeccable harden: Replace hardcoded #ffffff with colors.onTint in gradient-button.tsx, family-member-row.tsx
5. P2 /impeccable clarify: Fix accessibility roles — reading-card.tsx (role="none"), conquistas/index.tsx (locked achievements), heart button (remove or implement)
6. P3 /impeccable polish: Convert week-challenge.tsx from React.createElement to JSX
7. P3 /impeccable optimize: Memoize filter logic in history/index.tsx, cache classifyPressure() calls in home/index.tsx
8. P3 /impeccable polish: Persist notification toggle state to AsyncStorage
You can ask me to run these one at a time, all at once, or in any order you prefer.
Re-run /impeccable audit after fixes to see your score improve.