import { EventBus } from '../../core/utils/EventBus.js'
import { AdPolicy } from './AdPolicy.js'
import { RewardTicket } from './RewardTicket.js'

/**
 * Service de publicité et de plateforme (patron Adaptateur).
 *
 * Le jeu ne connaît que cette interface ; chaque portail a sa sous-classe
 * (CrazyGamesAdService, PokiAdService), chargée seulement dans le build de ce
 * portail. Le build de notre site utilise NoAdService : aucun script tiers.
 *
 * Événements : `pause` (une pub commence : couper le son, bloquer les commandes)
 * et `resume` (elle est finie ou a échoué). Leur argument dit d'où vient la pause :
 * rien pour nos publicités, `'platform'` quand la plateforme l'impose (v6.4 :
 * onglet caché, publicité qu'elle lance d'elle-même).
 */
export class AdService extends EventBus {
  /** Identifiant de la plateforme. */
  id = 'none'
  #busy = false

  /** @param {AdPolicy} [policy] */
  constructor(policy = new AdPolicy()) {
    super()
    this.policy = policy
  }

  /** Des vidéos récompensées peuvent-elles être proposées ? */
  get rewardedAvailable() {
    return false
  }

  /** Une pub est-elle en cours ? */
  get busy() {
    return this.#busy
  }

  /** Initialise le SDK (sans jamais échouer : le jeu continue sans pub). */
  async init() {}

  /** Le jeu est chargé et prêt. */
  loadingFinished() {}
  /** Le joueur commence ou reprend une partie. */
  gameplayStart() {}
  /** Le joueur quitte la partie (fin, pause, menu). */
  gameplayStop() {}

  /**
   * Lien de partage du portail portant des paramètres (v3.9, « Bats mon tir »),
   * ou null : le jeu utilise alors l'adresse de notre site.
   * @param {Record<string, string>} params
   * @returns {Promise<string | null>}
   */
  async inviteLink(params) { // eslint-disable-line no-unused-vars
    return null
  }

  /** Paramètre reçu par un lien de partage ouvert sur le portail, ou null. */
  inviteParam(key) { // eslint-disable-line no-unused-vars
    return null
  }

  /** Moment fort (record, série) : célébration propre au portail. */
  happytime() {}

  /** Score courant du joueur, à chaque changement (statistiques du portail, v5.6.1). */
  reportScore(score) {} // eslint-disable-line no-unused-vars

  /** Niveau qui vient d'être réussi (statistiques du portail, v5.6.1). */
  reportLevel(level) {} // eslint-disable-line no-unused-vars

  /** Progression globale du joueur, de 0 à 100 (statistiques du portail). */
  reportProgress(percent) {} // eslint-disable-line no-unused-vars

  /** Fin d'un niveau, gagné ou perdu (v6.4 : étapes des niveaux pour Playgama). */
  levelEnded(won) {} // eslint-disable-line no-unused-vars

  /**
   * Le jeu peut-il montrer des liens vers l'extérieur (partage, courriel) ?
   * Playgama les interdit (v6.4).
   */
  get externalLinksAllowed() {
    return true
  }

  /**
   * La plateforme tient-elle le jeu en pause (au démarrage ; ensuite, événements
   * `pause` / `resume` avec `'platform'`) ?
   */
  get platformPaused() {
    return false
  }

  /**
   * Le portail demande-t-il de couper le son ? (événement `mute` à chaque changement)
   */
  get portalMuted() {
    return false
  }

  /**
   * Langue du joueur selon le portail (ex. « en-US »), ou null.
   * Règle CrazyGames : utiliser la langue fournie par le SDK, l'anglais à défaut.
   */
  get locale() {
    return null
  }

  /** Stockage synchronisé de la plateforme (interface de localStorage) ou null. */
  get cloudStorage() {
    return null
  }

  /**
   * Le jeu peut-il toucher au stockage du navigateur (localStorage, sessionStorage) ?
   * Playgama l'interdit (règle 3.2.1, v6.4.1) : sa sauvegarde passe par le Bridge seul.
   */
  get browserStorageAllowed() {
    return true
  }

  /**
   * La langue vient-elle seulement du portail (ni l'adresse, ni le navigateur) ?
   * Playgama l'exige (règle 3.4.2, v6.4.1) : sa langue, l'anglais à défaut.
   */
  get platformLanguageOnly() {
    return false
  }

  /**
   * Interstitiel entre deux niveaux, si les règles de fréquence le permettent.
   * @returns {Promise<boolean>} une pub a-t-elle été montrée ?
   */
  async interstitial() {
    this.policy.levelDone()
    if (this.#busy || !this.policy.canInterstitial()) return false
    const shown = await this.#wrap((pause) => this._showInterstitial(pause))
    if (shown) this.policy.shown()
    return shown
  }

  /**
   * Vidéo récompensée, à la demande du joueur.
   * @param {string} purpose récompense visée (voir REWARDS)
   * @returns {Promise<RewardTicket | null>} ticket si la vidéo a été vue en entier
   */
  async rewarded(purpose) {
    if (this.#busy || !this.rewardedAvailable) return null
    const ok = await this.#wrap((pause) => this._showRewarded(pause))
    this.policy.shown()
    return ok ? RewardTicket.issue(purpose) : null
  }

  async #wrap(show) {
    this.#busy = true
    let paused = false
    const pause = () => {
      if (!paused) this.emit('pause')
      paused = true
    }
    try {
      return (await show(pause)) === true
    } catch {
      return false
    } finally {
      this.#busy = false
      if (paused) this.emit('resume')
    }
  }

  /* À fournir par les sous-classes. `pause` doit être appelé au début de la pub. */
  /** @returns {Promise<boolean>} */
  async _showInterstitial() {
    return false
  }
  /** @returns {Promise<boolean>} vidéo vue jusqu'au bout */
  async _showRewarded() {
    return false
  }
}

/** Notre site et la démo : aucune publicité, aucun script tiers. */
export class NoAdService extends AdService {}
