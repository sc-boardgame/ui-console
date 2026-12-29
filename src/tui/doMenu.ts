// The legal-commands drill-down menu (plan §7.2–7.4): fetch legal commands, print a
// frame-aware context banner (§7.3), navigate the pure `buildMenuTree`, and hand a chosen
// leaf to the shared confirm/submit path. Returns a result the play loop can act on.

import { buildMenuTree } from '../core/commands/grouping.js'
import { collateralDamageInSettlementOrder, labelAbilityPause } from '../core/format/battle.js'
import { labelVictory } from '../core/format/victory.js'
import type { MenuNode } from '../core/commands/grouping.js'
import type { PlayerView } from '../core/model/view.js'
import { topFrame } from '../core/model/view.js'
import type { CatalogIndex } from '../core/catalogIndex.js'
import { labelOrder } from '../core/format/idLabels.js'
import { bold, dim } from './ansi.js'
import { CANCEL, input, select } from './prompts.js'
import { labelCtx } from './context.js'
import type { ReplContext } from './context.js'
import { confirmAndSend, runManualCompose } from './composeFlow.js'

export type DoMenuResult = 'sent' | 'empty' | 'cancelled'

function planetName(catalog: CatalogIndex | undefined, id: string): string {
  return catalog ? catalog.planetName(id) : id
}

/** One-line "why these commands are on offer" banner from the view's top frame (§7.3). */
export function contextBanner(view: PlayerView, catalog?: CatalogIndex): string {
  const frame = topFrame(view)
  if (!frame) return 'your move'
  switch (frame['@kind']) {
    case 'SetupFrame': {
      if (frame.pendingBaseDecision)
        return `Setup — base decision owed for ${planetName(catalog, frame.pendingBaseDecision.planet)}`
      if (frame.pendingZAxisRoutePlacement.length > 0)
        return `Setup — z-axis route placement (${frame.pendingZAxisRoutePlacement.join(', ')} to act)`
      return `Setup — step ${frame.step}`
    }
    case 'PlanningFrame':
      // BW10.13 (Khala Devotee): the last end-of-Planning pause, after every placement.
      // `?.` because an older server's frame doesn't carry the field.
      if (frame.pendingOrderStackRotationChoices?.length > 0)
        return `Planning closing — order-stack rotation owed by ${frame.pendingOrderStackRotationChoices.join(', ')} (Khala Devotee)`
      return 'Planning — place an order'
    case 'ExecutionFrame':
      return frame.revealed
        ? `Order revealed: ${labelOrder(frame.revealed)} — execute it or take an event card`
        : 'Your execution turn — reveal an order first'
    case 'BuildFrame': {
      // M10.4 (`SPO-BG-060`): once the special-order discount is claimed it can't be claimed
      // again this order — worth a banner note the same way `unitsBuilt` already is.
      const discount = frame.specialDiscountUsed ? ' · special discount used' : ''
      // BW10.11 (Make Do With Little): the once-per-order free worker/transport.
      const free = frame.freeBuildUsed ? ' · free build used' : ''
      return `Build order on ${planetName(catalog, frame.planet)} — step ${frame.step} (built ${frame.unitsBuilt})${discount}${free} · pass advances`
    }
    case 'ResearchFrame': {
      // M10.2: a Research order's own sub-step cursor. At SPECIAL_CAPABILITY the step is
      // mandatory — `PassResearchStep` is refused there with `WrongResearchStep` — worth saying
      // up front rather than letting the player discover it via a rejection.
      const base = `Research order on ${planetName(catalog, frame.planet)} — step ${frame.step}`
      return frame.step === 'SPECIAL_CAPABILITY' ? `${base} (mandatory — passing is refused here)` : base
    }
    case 'DefendFrame':
      // BW6, and BW11's Fortified Position from Regrouping Step 8 — `player` says whose it is.
      return `Defend order${frame.player ? ` (${frame.player})` : ''} on ${planetName(catalog, frame.planet)} area ${frame.areaIndex} — move/transport units in, or pass to place the guard token`
    case 'MobilizeFrame':
      return `Mobilize on ${planetName(catalog, frame.planet)} — move/transport units${frame.recallUsed ? '' : ' (Recall still available)'}, or pass to close`
    case 'BattleFrame': {
      const base = `Battle on ${planetName(catalog, frame.planet)} area ${frame.areaIndex} — step ${frame.step}${frame.awaiting ? ` (${frame.awaiting} to act)` : ''}`
      if (!frame.pending) {
        if (frame.step === 'RESOLVE_SPLASH_DAMAGE' && frame.triggeredSplash.length > 0) {
          return `${base} — ${frame.triggeredSplash.length} splash casualty/casualties owed`
        }
        // Engine 42a5e5d: triggered Collateral Damage is chosen once every skirmish has resolved,
        // attacker's first — it no longer parks a skirmish, so it never shows up in `pending`.
        if (frame.step === 'RESOLVE_SKIRMISHES' && frame.triggeredCollateralDamage.length > 0) {
          const next = collateralDamageInSettlementOrder(frame.triggeredCollateralDamage)[0]!
          return `${base} — ${frame.triggeredCollateralDamage.length} Collateral Damage trigger(s) queued, next: ${next.side} (skirmish ${next.skirmishIndex})`
        }
        if (frame.step === 'START_OF_BATTLE_ABILITIES') {
          return `${base} — use a start-of-battle ability or pass`
        }
        return base
      }
      if (frame.pending['@kind'] === 'Retreat') {
        return `${base} — ${frame.pending.side} owes a retreat of ${frame.pending.requiredCount} unit(s)`
      }
      if (frame.pending['@kind'] === 'ExcessUnitLoss') {
        return `${base} — ${frame.pending.side} must choose ${frame.pending.requiredCount} unit(s) to lose`
      }
      if (frame.pending['@kind'] === 'StartOfBattleForcedDestroy') {
        return `${base} — ${frame.pending.abilityOwner}'s opponent must choose a unit to destroy`
      }
      if (frame.pending['@kind'] === 'InstallationSwapOffer') {
        return `${base} — Infest Command Center decision from ${frame.pending.holder}`
      }
      const p = frame.pending
      const facets: string[] = []
      if (p.awaitingTargetChoice.length > 0) facets.push(`target choice from ${p.awaitingTargetChoice.join(', ')}`)
      if (p.awaitingCancelReplacement.length > 0) facets.push(`Cancel replacement from ${p.awaitingCancelReplacement.join(', ')}`)
      if (p.awaitingCloakWithdrawal.length > 0) facets.push(`cloak withdrawal decision from ${p.awaitingCloakWithdrawal.map((e) => e.key).join(', ')}`)
      if (p.awaitingAbilityChoice != null)
        facets.push(`${labelAbilityPause(p.awaitingAbilityChoice.kind)} from ${p.awaitingAbilityChoice.side}`)
      if (p.awaitingRechargeChoice != null) facets.push(`Recharge decision from ${p.awaitingRechargeChoice}`)
      return facets.length > 0
        ? `${base} — skirmish ${p.skirmishIndex} awaits: ${facets.join('; ')}`
        : `${base} — skirmish ${p.skirmishIndex} resolution pending`
    }
    case 'RegroupingFrame': {
      // BW11 Stage III decisions hold Step 5 until they drain — say who they wait on.
      const owed: string[] = []
      if (frame.pendingLeadershipCardResolutions?.length > 0)
        owed.push(`Leadership card resolution from ${frame.pendingLeadershipCardResolutions.join(', ')}`)
      if (frame.pendingFreeUnitPlacement)
        owed.push(`${frame.pendingFreeUnitPlacement.remaining} free unit(s) from ${frame.pendingFreeUnitPlacement.player}`)
      if (frame.pendingPsiDisruptor)
        owed.push(
          frame.pendingPsiDisruptor['@kind'] === 'ChoosingPlanet'
            ? `Psi-Disruptor planet choice from ${frame.pendingPsiDisruptor.player}`
            : `Psi-Disruptor retreat from ${frame.pendingPsiDisruptor.retreatQueue[0] ?? '?'}`,
        )
      // BW11 Subtle Planning: deferred players choose in a second roster after the others reveal.
      const choice = frame.pendingLeadershipChoice
      if (choice && choice.deferred?.length > 0 && choice.awaiting.length > 0)
        owed.push(`Leadership choice from ${choice.awaiting.join(', ')} (then ${choice.deferred.join(', ')}, via Subtle Planning)`)
      if (owed.length > 0) return `Regrouping — waiting on ${owed.join('; ')}`
      return 'Regrouping — play event cards / discard to hand limit'
    }
    case 'GameOverFrame':
      return `Game over — ${labelVictory(frame.resolution)}: ${frame.winners.join(', ')}`
    default:
      return 'your move'
  }
}

export async function openDoMenu(ctx: ReplContext): Promise<DoMenuResult> {
  if (!ctx.session.activeSeat) {
    ctx.printer.println('no active seat — add a seat token first (seat add <token>)')
    return 'cancelled'
  }

  const status = await ctx.session.status()
  let legal = await ctx.session.legalCommands()
  if (legal.length === 0) {
    ctx.printer.println(
      `Nothing to do — waiting for ${status.currentPlayer ?? 'the game'} (round ${status.round}, ${status.phase})`,
    )
    return 'empty'
  }

  const { view } = await ctx.session.view()
  const navHint = dim('(menu navigation is local — nothing reaches the game until you confirm Send)')
  let banner = bold(contextBanner(view, ctx.session.catalog))
  // Outside play mode the banner prints once; inside it, every level starts from a fresh
  // frame redraw (ctx.frameRedraw) and re-prints the banner, so the menu never stacks.
  if (!ctx.frameRedraw) {
    ctx.printer.println(banner)
    ctx.printer.println(navHint)
  }

  const routesOf = (v: PlayerView) => v.state.routes.map((r) => r.value)
  let tree = buildMenuTree(legal, labelCtx(ctx, routesOf(view), view))
  const stack: MenuNode[][] = [tree]
  let builtAtSeq = ctx.session.lastSeq

  for (;;) {
    // The game may have moved while a prompt was open (another console/seat acted). Offering
    // the stale list would only harvest rejections — rebuild it whenever events arrived.
    if (ctx.session.lastSeq !== builtAtSeq) {
      builtAtSeq = ctx.session.lastSeq
      legal = await ctx.session.legalCommands()
      if (legal.length === 0) {
        const now = await ctx.session.status()
        ctx.printer.println(
          `Nothing to do — waiting for ${now.currentPlayer ?? 'the game'} (round ${now.round}, ${now.phase})`,
        )
        return 'empty'
      }
      const fresh = await ctx.session.view()
      banner = bold(contextBanner(fresh.view, ctx.session.catalog))
      tree = buildMenuTree(legal, labelCtx(ctx, routesOf(fresh.view), fresh.view))
      stack.length = 0
      stack.push(tree)
      if (!ctx.frameRedraw) ctx.printer.println(banner)
    }
    if (ctx.frameRedraw) {
      await ctx.frameRedraw()
      ctx.printer.println(banner)
      ctx.printer.println(navHint)
    }
    if (ctx.stickyNotice.length > 0) {
      ctx.printer.printLines(ctx.stickyNotice)
      ctx.stickyNotice = []
    }
    const level = stack[stack.length - 1]!
    const isRoot = stack.length === 1

    type Choice =
      | { node: MenuNode }
      | { back: true }
      | { refresh: true }
      | { compose: true }
    const choices: { name: string; value: Choice }[] = level.map((n) => ({ name: n.label, value: { node: n } }))
    if (isRoot) {
      choices.push({ name: '[refresh]', value: { refresh: true } })
      choices.push({ name: '[manual compose]', value: { compose: true } })
    }
    choices.push({ name: isRoot ? '[close menu]' : '.. back', value: { back: true } })

    const sel = await select(isRoot ? 'what would you like to do?' : 'choose', choices)
    if (sel === CANCEL || 'back' in sel) {
      if (isRoot) return 'cancelled'
      stack.pop()
      continue
    }
    if ('refresh' in sel) {
      legal = await ctx.session.legalCommands()
      if (legal.length === 0) {
        ctx.printer.println('Nothing to do — the legal-command list is now empty')
        return 'empty'
      }
      const fresh = await ctx.session.view()
      tree = buildMenuTree(legal, labelCtx(ctx, routesOf(fresh.view), fresh.view))
      stack.length = 0
      stack.push(tree)
      continue
    }
    if ('compose' in sel) {
      const typeName = await input('command type to compose', '')
      if (typeName !== CANCEL && typeName.trim()) {
        const out = await runManualCompose(ctx, typeName.trim())
        if (out === 'sent') return 'sent'
      }
      continue
    }

    const node = sel.node
    if (node.kind === 'group') {
      stack.push(node.children())
      continue
    }
    const out = await confirmAndSend(ctx, node.command, {
      autoEdit: node.collapsedCount !== undefined,
    })
    if (out === 'sent') return 'sent'
    // 'back' → stay on the current level
  }
}
