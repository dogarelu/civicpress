import 'zone.js';
import '@angular/compiler';
import './styles.css';
import { bootstrapApplication } from '@angular/platform-browser';
import { installSocialEmbedResize } from '@civicpress/shared';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';

if (typeof window !== 'undefined') installSocialEmbedResize(window);

bootstrapApplication(AppComponent, appConfig).catch((err) => console.error(err));
