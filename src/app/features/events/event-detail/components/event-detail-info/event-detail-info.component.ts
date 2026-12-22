import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { IEvent, IEventImage } from '@/app/_core/model';

@Component({
  selector: 'app-event-detail-info',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './event-detail-info.component.html',
  styleUrl: './event-detail-info.component.css',
  host: {
    class: 'lg:col-span-2 space-y-5 block'
  }
})
export class EventDetailInfoComponent {
  @Input() event!: IEvent;
  @Input() currentImageIndex: number = 0;

  @Output() previousImage = new EventEmitter<void>();
  @Output() nextImage = new EventEmitter<void>();
  @Output() selectImage = new EventEmitter<number>();

  /** Identifiants des images dont le chargement a échoué (stockage injoignable…). */
  failedImages = new Set<number>();

  /** Toutes les images de l'événement (le détail les renvoie toutes), triées par position. */
  get images(): IEventImage[] {
    return [...(this.event?.images ?? [])].sort((a, b) => a.position - b.position);
  }

  get current(): IEventImage | undefined {
    const images = this.images;
    return images[this.currentImageIndex] ?? images[0];
  }

  onImageError(image: IEventImage): void {
    this.failedImages.add(image.id);
  }
}
