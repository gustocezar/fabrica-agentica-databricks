import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CatalogGallery, type GalleryData } from './views/CatalogGallery.tsx';
import { catalogAppearance, type CatalogAppearance } from '../../shared/catalog-gallery.ts';
import './catalog-offline.css';

type Report = GalleryData & { title: string; subtitle?: string; appearance?: CatalogAppearance; snapshot?: string };
const data: Report = JSON.parse(document.getElementById('gallery-data')!.textContent!);

function OfflineGallery() {
  const [appearance, setAppearance] = useState(() => catalogAppearance(data.appearance));
  return <main>
    <h1>{data.title}</h1>
    {data.subtitle && <p>{data.subtitle}</p>}
    <p role="status">{data.snapshot ?? 'Captura offline. Os filtros operam sobre os valores incluídos no arquivo.'}</p>
    <CatalogGallery {...data} appearance={appearance} onAppearance={setAppearance} />
  </main>;
}

createRoot(document.getElementById('root')!).render(<OfflineGallery />);
