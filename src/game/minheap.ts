export class MinHeap {
  private ids: number[] = [];
  private fs: number[] = [];
  get size() { return this.ids.length; }
  clear() { this.ids.length = 0; this.fs.length = 0; }
  push(id: number, f: number) {
    this.ids.push(id);
    this.fs.push(f);
    let i = this.ids.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= this.fs[i]) break;
      const ti = this.ids[i]; this.ids[i] = this.ids[p]; this.ids[p] = ti;
      const tf = this.fs[i]; this.fs[i] = this.fs[p]; this.fs[p] = tf;
      i = p;
    }
  }
  pop() {
    const top = this.ids[0];
    const li = this.ids.pop()!;
    const lf = this.fs.pop()!;
    if (this.ids.length) {
      this.ids[0] = li;
      this.fs[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.ids.length && this.fs[l] < this.fs[m]) m = l;
        if (r < this.ids.length && this.fs[r] < this.fs[m]) m = r;
        if (m === i) break;
        const ti = this.ids[i]; this.ids[i] = this.ids[m]; this.ids[m] = ti;
        const tf = this.fs[i]; this.fs[i] = this.fs[m]; this.fs[m] = tf;
        i = m;
      }
    }
    return top;
  }
}
