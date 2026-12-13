/**
 * Tracks every listener, observer, timer, and rAF so destroy() can drop them all.
 * The canvas adapter never leaves a handle behind; tests assert this.handles === 0.
 */
export type Disposer = () => void;

export class HostRegistry {
  private readonly disposers: Disposer[] = [];
  private closed = false;
  handles = 0;

  add(disposer: Disposer): void {
    if (this.closed) {
      disposer();
      return;
    }
    this.handles += 1;
    this.disposers.push(() => {
      this.handles -= 1;
      disposer();
    });
  }

  on<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K | string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void {
    target.addEventListener(type, listener, options);
    this.add(() => target.removeEventListener(type, listener, options));
  }

  raf(callback: FrameRequestCallback, assign: (id: number) => void): void {
    const id = requestAnimationFrame(callback);
    assign(id);
    this.add(() => cancelAnimationFrame(id));
  }

  interval(handler: () => void, ms: number): void {
    const id = setInterval(handler, ms);
    this.add(() => clearInterval(id));
  }

  timeout(handler: () => void, ms: number): void {
    const id = setTimeout(handler, ms);
    this.add(() => clearTimeout(id));
  }

  observer(observer: { disconnect: () => void }): void {
    this.add(() => observer.disconnect());
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    while (this.disposers.length) {
      const d = this.disposers.pop();
      try {
        d?.();
      } catch {
        /* still drop the rest */
      }
    }
    this.handles = 0;
  }

  get destroyed(): boolean {
    return this.closed;
  }
}
