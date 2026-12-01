/**
 * AudioEngine: AudioContext pipeline management, playback lifecycle,
 * and audio.currentTime clock authority.
 */

import { EXPERIENCE_CONFIG } from '../app/ExperienceConfig.js';
import { experienceState } from '../app/ExperienceState.js';
import { audioAnalyzer } from './AudioAnalyzer';
import { musicExcerpt } from './MusicExcerpt.js';

export class AudioEngine {
  private audioElement: HTMLAudioElement | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;

  private _isLoaded = false;
  private _isPlaying = false;
  private _userInitiated = false;
  private _pendingAutoplayUnlock = false;

  get isLoaded(): boolean {
    return this._isLoaded;
  }

  get isPlaying(): boolean {
    return this._isPlaying;
  }

  get hasStarted(): boolean {
    return this._userInitiated;
  }

  get pendingAutoplayUnlock(): boolean {
    return this._pendingAutoplayUnlock;
  }

  get currentTime(): number {
    if (!this.audioElement) return 0;
    return this.audioElement.currentTime;
  }

  get context(): AudioContext | null {
    return this.audioContext;
  }

  /** Seek to an absolute timestamp clamped within the authored excerpt bounds */
  seekTo(absoluteSec: number): void {
    if (!this.audioElement) return;
    const { sourceStart, sourceEnd } = musicExcerpt;
    const newTime = Math.max(sourceStart, Math.min(sourceEnd - 0.5, absoluteSec));
    this.audioElement.currentTime = newTime;
    if (experienceState.phase === 'COMPLETE' && newTime < sourceEnd - 0.5) {
      experienceState.setPhase(this._isPlaying ? 'PLAYING' : 'PAUSED');
    }
  }

  /** Seek forward or backward within the authored excerpt bounds */
  seekRelative(deltaSec: number): void {
    if (!this.audioElement) return;
    this.seekTo(this.audioElement.currentTime + deltaSec);
  }

  /** Skip cleanly to the end of the track and enter COMPLETE state */
  skipToEnd(): void {
    if (!this.audioElement) return;
    this.audioElement.pause();
    this.audioElement.currentTime = musicExcerpt.sourceEnd;
    this._isPlaying = false;
    audioAnalyzer.reset();
    experienceState.setPhase('COMPLETE');
  }

  /** Set master gain [0.0 – 1.0] */
  setVolume(v: number): void {
    const clamped = Math.max(0, Math.min(1, v));
    if (this.gainNode) {
      this.gainNode.gain.value = clamped;
    }
  }

  /** Current master gain value */
  getVolume(): number {
    return this.gainNode ? this.gainNode.gain.value : 1.0;
  }

  /** Check if loop is enabled */
  get isLooping(): boolean {
    return this.audioElement?.loop ?? false;
  }

  /** Toggle loop state */
  toggleLoop(): boolean {
    if (this.audioElement) {
      this.audioElement.loop = !this.audioElement.loop;
      return this.audioElement.loop;
    }
    return false;
  }

  setLoop(val: boolean): void {
    if (this.audioElement) {
      this.audioElement.loop = val;
    }
  }

  /**
   * Prepares the audio element and verifies file availability
   */
  async load(): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio();
      this.audioElement = audio;
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.src = EXPERIENCE_CONFIG.audioPath;

      const onCanPlay = () => {
        cleanup();
        this._isLoaded = true;
        console.log('[AudioEngine] Audio loaded successfully. Duration:', audio.duration);
        experienceState.setPhase('READY');
        resolve();
      };

      const onError = (e: Event) => {
        cleanup();
        const err = audio.error;
        let msg = `Failed to load audio from ${EXPERIENCE_CONFIG.audioPath}.`;
        if (err?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
          msg += ' The audio file was not found or format is unsupported. Ensure public/audio/experience.mp3 is present.';
        }
        console.error('[AudioEngine]', msg, err, e);
        experienceState.setError(msg);
        reject(new Error(msg));
      };

      const cleanup = () => {
        audio.removeEventListener('canplaythrough', onCanPlay);
        audio.removeEventListener('loadeddata', onCanPlay);
        audio.removeEventListener('error', onError);
      };

      audio.addEventListener('canplaythrough', onCanPlay, { once: true });
      audio.addEventListener('loadeddata', onCanPlay, { once: true });
      audio.addEventListener('error', onError, { once: true });

      audio.load();
    });
  }

  /**
   * Setup Web Audio graph on first explicit user gesture
   */
  private setupWebAudio(): void {
    if (this.audioContext || !this.audioElement) return;

    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioContext = new AudioContextClass();

    this.sourceNode = this.audioContext.createMediaElementSource(this.audioElement);
    this.analyserNode = this.audioContext.createAnalyser();
    this.gainNode = this.audioContext.createGain();

    this.gainNode.gain.value = 1.0;

    // Chain: MediaElementSource -> AnalyserNode -> GainNode -> Destination
    this.sourceNode.connect(this.analyserNode);
    this.analyserNode.connect(this.gainNode);
    this.gainNode.connect(this.audioContext.destination);

    audioAnalyzer.init(this.analyserNode);

    // Audio pause/ended handlers
    this.audioElement.addEventListener('pause', () => {
      if (this._isPlaying && !musicExcerpt.isComplete(this.currentTime)) {
        this._isPlaying = false;
        if (experienceState.phase === 'PLAYING') {
          experienceState.setPhase('PAUSED');
        }
      }
    });

    this.audioElement.addEventListener('ended', () => {
      this._isPlaying = false;
      experienceState.setPhase('COMPLETE');
    });
  }

  /**
   * Start playback at the authored excerpt start.
   * When allowAutoplayDeferred is true (e.g. entering VR without a page gesture),
   * autoplay blocks are caught silently and queued for unlock on the first XR gesture.
   */
  async play(allowAutoplayDeferred = false): Promise<void> {
    if (!this.audioElement) {
      throw new Error('AudioElement not initialized');
    }

    this._userInitiated = true;
    this.setupWebAudio();

    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
      } catch (_) {
        // Will retry on gesture
      }
    }

    // Seek to authored excerpt start
    this.audioElement.currentTime = musicExcerpt.sourceStart;
    try {
      await this.audioElement.play();
      this._isPlaying = true;
      this._pendingAutoplayUnlock = false;
      experienceState.setPhase('PLAYING');
      console.log(`[AudioEngine] Playing from ${musicExcerpt.sourceStart}s`);
    } catch (err) {
      if (allowAutoplayDeferred) {
        this._pendingAutoplayUnlock = true;
        console.warn('[AudioEngine] Autoplay deferred until first XR/user gesture:', err);
        return;
      }
      console.error('[AudioEngine] Play failed:', err);
      experienceState.setError('Audio playback failed to start. User interaction required.');
      throw err;
    }
  }

  /** Unlock deferred audio playback on the first legitimate controller/hand/pointer gesture */
  async unlockOnGesture(): Promise<void> {
    if (!this._pendingAutoplayUnlock || this._isPlaying || !this._isLoaded || !this.audioElement) return;
    this._pendingAutoplayUnlock = false;
    try {
      this.setupWebAudio();
      if (this.audioContext && this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      await this.audioElement.play();
      this._isPlaying = true;
      experienceState.setPhase('PLAYING');
      console.log('[AudioEngine] Audio unlocked on first user/XR gesture');
    } catch (err) {
      this._pendingAutoplayUnlock = true;
      console.warn('[AudioEngine] Gesture audio unlock retry needed:', err);
    }
  }

  pause(): void {
    if (this.audioElement && this._isPlaying) {
      this.audioElement.pause();
      this._isPlaying = false;
      experienceState.setPhase('PAUSED');
    }
  }

  async resume(): Promise<void> {
    if (!this.audioElement || this._isPlaying) return;
    this.setupWebAudio();
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
    try {
      await this.audioElement.play();
      this._isPlaying = true;
      experienceState.setPhase('PLAYING');
    } catch (err) {
      console.error('[AudioEngine] Resume failed:', err);
    }
  }

  /** Play from start if not yet started or completed; otherwise resume from current position */
  async playOrResume(): Promise<void> {
    if (!this.audioElement) return;
    if (!this._userInitiated || musicExcerpt.isComplete(this.currentTime)) {
      await this.play();
    } else {
      await this.resume();
    }
  }

  stop(): void {
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.currentTime = musicExcerpt.sourceStart;
      this._isPlaying = false;
    }
    this._userInitiated = false;
    this._pendingAutoplayUnlock = false;
    audioAnalyzer.reset();
    if (this._isLoaded) {
      experienceState.setPhase('READY');
    }
  }

  replay(): void {
    this.stop();
    this.play();
  }
}

export const audioEngine = new AudioEngine();
