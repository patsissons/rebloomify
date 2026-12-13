import type {
  AiProviderId,
  DraftRecipeRequest,
  LabelScan,
  RecipeDraft,
} from '@rebloomify/core'
import type { DraftContext } from './context'
import * as openrouter from './openrouter'
import type { ModelSetting } from './openrouter'

/**
 * What every AI connector module provides. To add a provider: describe it
 * in AI_PROVIDERS (core), implement this interface, and register it below.
 */
export interface AiProvider {
  /** Whether the provider accepts this key. */
  checkKey(
    fetcher: typeof fetch,
    apiKey: string,
  ): Promise<'valid' | 'invalid' | 'unknown'>
  /** Read a coffee bag photo (a data URL). Throws AiError. */
  scanLabel(
    fetcher: typeof fetch,
    apiKey: string,
    imageDataUrl: string,
    model?: ModelSetting,
  ): Promise<LabelScan>
  /**
   * Draft a recipe from a web search about the coffee, the roaster's page
   * and similar coffees' recipes. Throws AiError.
   */
  draftRecipe(
    fetcher: typeof fetch,
    apiKey: string,
    input: DraftRecipeRequest,
    context?: DraftContext,
    model?: ModelSetting,
  ): Promise<RecipeDraft>
  /** Present when the provider has a "connect your account" approval flow. */
  oauth?: {
    connectUrl(callbackUrl: string, codeChallenge: string): string
    exchangeCode(
      fetcher: typeof fetch,
      code: string,
      codeVerifier: string,
    ): Promise<string>
  }
}

export const PROVIDERS: Record<AiProviderId, AiProvider> = {
  openrouter: {
    checkKey: openrouter.checkKey,
    scanLabel: openrouter.scanLabel,
    draftRecipe: openrouter.draftRecipe,
    oauth: {
      connectUrl: openrouter.connectUrl,
      exchangeCode: openrouter.exchangeCode,
    },
  },
}
