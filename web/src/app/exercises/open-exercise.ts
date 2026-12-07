import { MatDialog } from '@angular/material/dialog';
import { Exercise } from './exercise.data';
import { ExerciseDetail } from './exercise-detail';

export const openExercise = (dialog: MatDialog, ex: Exercise) =>
  dialog.open(ExerciseDetail, { data: ex, width: '100vw', maxWidth: '640px', maxHeight: '92vh', autoFocus: false });
