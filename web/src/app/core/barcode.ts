import { Component, ElementRef, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';

/** Escáner de código de barras con la cámara (BarcodeDetector de Chrome Android). Si no hay soporte, se escribe a mano. */
@Component({
  selector: 'app-barcode',
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatIconModule],
  styles: `
    .cam { position: relative; width: 100%; aspect-ratio: 4 / 3; background: #000; border-radius: 12px; overflow: hidden; }
    .cam video { width: 100%; height: 100%; object-fit: cover; }
    .cam .line { position: absolute; left: 10%; right: 10%; top: 50%; height: 2px; background: var(--mat-sys-error); box-shadow: 0 0 8px var(--mat-sys-error); }
  `,
  template: `
    <h2 mat-dialog-title>Código de barras</h2>
    <mat-dialog-content>
      @if (supported()) {
        <div class="cam"><video #video playsinline muted></video><div class="line"></div></div>
        <p class="muted">{{ status() }}</p>
      } @else {
        <p class="muted">Tu navegador no puede leer códigos con la cámara. Escribe los números que están debajo de las barras.</p>
      }
      <mat-form-field class="full" style="margin-top:8px">
        <mat-label>Escribir el código</mat-label>
        <input matInput inputmode="numeric" [(ngModel)]="manual" (keydown.enter)="useManual()" placeholder="7750…">
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>Cancelar</button>
      <button matButton="filled" (click)="useManual()" [disabled]="manual.replace(nonDigit, '').length < 8">Usar código</button>
    </mat-dialog-actions>
  `,
})
export class BarcodeScanner implements OnInit, OnDestroy {
  private ref = inject(MatDialogRef<BarcodeScanner, string>);
  private video = viewChild<ElementRef<HTMLVideoElement>>('video');
  readonly supported = signal('BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia);
  readonly status = signal('Apunta al código, a unos 15 cm.');
  readonly nonDigit = /\D/g;
  manual = '';
  private stream: MediaStream | null = null;
  private timer: any;

  async ngOnInit() {
    if (!this.supported()) return;
    try {
      const Det = (window as any).BarcodeDetector;
      const formats = (await Det.getSupportedFormats?.()) || [];
      const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter(f => !formats.length || formats.includes(f));
      if (!want.length) { this.supported.set(false); return; }
      const det = new Det({ formats: want });
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      await new Promise(r => setTimeout(r));
      const v = this.video()?.nativeElement;
      if (!v) return;
      v.srcObject = this.stream; await v.play();
      const tick = async () => {
        try {
          const codes = v.readyState >= 2 ? await det.detect(v) : [];
          const c = codes.map((x: any) => String(x.rawValue || '')).find((x: string) => /^\d{8,14}$/.test(x));
          if (c) { navigator.vibrate?.(60); this.close(c); return; }
        } catch { /* sigue */ }
        this.timer = setTimeout(tick, 250);
      };
      tick();
    } catch {
      this.status.set('No se pudo abrir la cámara. Revisa el permiso o escribe el código.');
    }
  }
  useManual() { const c = this.manual.replace(/\D/g, ''); if (c.length >= 8) this.close(c); }
  private close(code: string) { this.ref.close(code); }
  ngOnDestroy() { clearTimeout(this.timer); this.stream?.getTracks().forEach(t => t.stop()); }
}

/** Abre el escáner y devuelve el código leído (o undefined). */
export function scanBarcode(dialog: MatDialog): Promise<string | undefined> {
  return new Promise(res => dialog.open(BarcodeScanner, { width: '100vw', maxWidth: '480px', autoFocus: false }).afterClosed().subscribe(res));
}
