import { TemplateRef } from '@angular/core';
import { MatBottomSheet, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';

/** Abre/cierra una hoja inferior (MatBottomSheet) a partir de un <ng-template>. */
export class SheetCtl {
  private ref: MatBottomSheetRef | null = null;
  constructor(private bs: MatBottomSheet) {}
  open(tpl: TemplateRef<unknown>, onClose?: () => void) {
    this.ref?.dismiss();
    const ref = (this.ref = this.bs.open(tpl, { autoFocus: 'first-tabbable' }));
    ref.afterDismissed().subscribe(() => { if (this.ref === ref) this.ref = null; onClose?.(); });
  }
  close() { this.ref?.dismiss(); }
}

/** Igual que SheetCtl pero con un diálogo (MatDialog) a pantalla casi completa. */
export class DialogCtl {
  private ref: MatDialogRef<unknown> | null = null;
  constructor(private dlg: MatDialog) {}
  open(tpl: TemplateRef<unknown>, onClose?: () => void) {
    const ref = (this.ref = this.dlg.open(tpl, { width: '100vw', maxWidth: '560px', maxHeight: '92vh', autoFocus: false }));
    ref.afterClosed().subscribe(() => { if (this.ref === ref) this.ref = null; onClose?.(); });
  }
  close() { this.ref?.close(); }
}
