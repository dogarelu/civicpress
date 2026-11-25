import 'zone.js';
import './styles.css';
import { bootstrapApplication } from '@angular/platform-browser';
import { installSocialEmbedResize } from '@civicpress/shared';
import { AdminAppComponent } from './app/admin-app.component';
import { appConfig } from './app/app.config';

if (typeof window !== 'undefined') installSocialEmbedResize(window);

bootstrapApplication(AdminAppComponent, appConfig).catch((err) => console.error(err));
