'use client';

import {
  PostComment,
  withProvider,
} from '@gitroom/frontend/components/new-launch/providers/high.order.provider';
import { FC, useEffect } from 'react';
import { Select } from '@gitroom/react/form/select';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { InstagramDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/instagram.dto';
import { InstagramCollaboratorsTags } from '@gitroom/frontend/components/new-launch/providers/instagram/instagram.tags';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { InstagramPreview } from '@gitroom/frontend/components/new-launch/providers/instagram/instagram.preview';

const postType = [
  { value: 'post',  label: 'Post / Reel' },
  { value: 'story', label: 'Story' },
];

/** ---------------------------
 *  Helpers di diagnostica
 *  ---------------------------
 */

// Validazione sintattica "soft" di un URL (http/https)
const looksLikeHttpUrl = (value?: unknown): value is string => {
  if (typeof value !== 'string' || !value) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Prova a "toccare" l'URL di un media dal browser:
 * - Se sembra un video mp4 => crea un <video> e ascolta loadedmetadata/error
 * - Altrimenti => crea un <img> e ascolta load/error
 * Restituisce un esito con log dettagliati sulla console.
 */
const probeMediaUrl = (src: string): Promise<{ ok: boolean; kind: 'video' | 'image'; detail?: any }> => {
  // euristica semplice: consideriamo "video" se l'URL contiene "mp4"
  const isVideo = src?.toLowerCase?.().includes('mp4');
  if (isVideo) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.crossOrigin = 'anonymous'; // best practice
      const onLoaded = () => {
        const detail = {
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          readyState: video.readyState,
          networkState: video.networkState,
          currentSrc: video.currentSrc || (video as any).src,
        };
        console.info('[IG probeMediaUrl][video] ✅ loadedmetadata', detail);
        cleanup();
        resolve({ ok: true, kind: 'video', detail });
      };
      const onError = (e: Event) => {
        const error = {
          code: video.error?.code, // 1..4 (MediaError)
          readyState: video.readyState,
          networkState: video.networkState,
          currentSrc: video.currentSrc || (video as any).src,
          event: e,
        };
        console.error('[IG probeMediaUrl][video] ❌ error', error);
        cleanup();
        resolve({ ok: false, kind: 'video', detail: error });
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
        video.src = '';
        video.load();
      };
      console.debug('[IG probeMediaUrl][video] requesting metadata for:', src);
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onError);
      // encodeURI per evitare problemi con spazi e caratteri speciali
      video.src = encodeURI(src);
    });
  }

  // Fallback: immagine
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // best practice
    const onLoad = () => {
      const detail = {
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        currentSrc: (img as any).currentSrc || img.src,
      };
      console.info('[IG probeMediaUrl][image] ✅ loaded', detail);
      cleanup();
      resolve({ ok: true, kind: 'image', detail });
    };
    const onError = (e: Event | string) => {
      const detail = {
        currentSrc: (img as any).currentSrc || img.src,
        event: e,
      };
      console.error('[IG probeMediaUrl][image] ❌ error', detail);
      cleanup();
      resolve({ ok: false, kind: 'image', detail });
    };
    const cleanup = () => {
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError as any);
      img.src = '';
    };
    console.debug('[IG probeMediaUrl][image] requesting:', src);
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError as any);
    img.src = encodeURI(src);
  });
};

const InstagramCollaborators: FC<{ values?: any }> = (props) => {
  const t = useT();
  const { watch, register } = useSettings();
  const postCurrentType = watch('post_type');

  // Log del render e del tipo post selezionato
  useEffect(() => {
    console.groupCollapsed('[InstagramCollaborators] Render');
    console.info('[InstagramCollaborators] props.values:', props?.values);
    console.info('[InstagramCollaborators] post_type (watch):', postCurrentType);
    console.groupEnd();
  }, [postCurrentType, props?.values]);

  return (
    <>
      <Select
        label="Post Type"
        {...register('post_type', { value: 'post' })}
      >
        <option value="">{t('select_post_type', 'Select Post Type...')}</option>
        {postType.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </Select>

      {postCurrentType !== 'story' && (
        <InstagramCollaboratorsTags
          label="Collaborators (max 3) - accounts can't be private"
          {...register('collaborators', { value: [] })}
        />
      )}
    </>
  );
};

export default withProvider<InstagramDto>({
  postComment: PostComment.COMMENT,
  minimumCharacters: [],
  SettingsComponent: InstagramCollaborators,
  CustomPreviewComponent: InstagramPreview,
  dto: InstagramDto,

  checkValidity: async ([firstPost, ...otherPosts] = [], settings) => {
    console.group('[IG checkValidity] start');
    console.time('[IG checkValidity] total');

    try {
      console.info('[IG checkValidity] settings:', settings);
      console.info('[IG checkValidity] firstPost (raw):', firstPost);
      console.info('[IG checkValidity] otherPosts (raw):', otherPosts);
      console.info('[IG checkValidity] firstPost length:', firstPost?.length ?? 0);

      if (!firstPost?.length) {
        console.warn('[IG checkValidity] ❌ No media provided');
        return 'Should have at least one media';
      }

      if ((firstPost?.length ?? 0) > 1 && settings?.post_type === 'story') {
        console.warn('[IG checkValidity] ❌ Story with more than one media');
        return 'Stories can only have one media';
      }

      // Normalizza i path in una lista di stringhe (come nel file originale)
      const mediaPaths: string[] =
        firstPost
          ?.filter((f) => (f?.path?.indexOf?.('mp4') ?? -1) > -1 || !!f?.path)
          ?.flatMap((p) => (Array.isArray(p?.path) ? p.path : [p?.path]))
          ?.filter((p): p is string => typeof p === 'string' && p.length > 0) ?? [];

      console.info('[IG checkValidity] mediaPaths:', mediaPaths);

      // --- (Nuovo) Probe degli URI: diagnostica non-bloccante per capire errori lato client
      // Nota: se vuoi renderla BLOCCANTE in validazione, cambia `probeFailures > 0` in un `return '...'`.
      console.time('[IG checkValidity] uri-probe');
      const probeResults = await Promise.all(
        mediaPaths.slice(0, settings?.post_type === 'story' ? 1 : mediaPaths.length) // su Story ci sarà 1 media
          .map((src, idx) => {
            if (!looksLikeHttpUrl(src)) {
              console.warn(`[IG checkValidity][probe #${idx}] ⚠️ URL non valido (syntactically):`, src);
              return Promise.resolve({ ok: false, kind: 'image' as const, detail: { reason: 'invalid_url_format', src } });
            }
            return probeMediaUrl(src);
          })
      );
      console.timeEnd('[IG checkValidity] uri-probe');

      const probeFailures = probeResults.filter((r) => !r.ok);
      if (probeFailures.length > 0) {
        console.warn('[IG checkValidity] ⚠️ URI probe failures:', probeFailures);
        // Se vuoi bloccare la pubblicazione su errore URI client-side, decommenta:
        // return 'One or more media URLs are not accessible from the client';
      } else {
        console.info('[IG checkValidity] ✅ All probed URIs look accessible from the browser');
      }

      // --- Calcolo durate video (come nel file originale, con log)
      console.time('[IG checkValidity] video-metadata');

      const checkVideosLength = await Promise.all(
        firstPost
          ?.filter((f) => (f?.path?.indexOf?.('mp4') ?? -1) > -1)
          ?.flatMap((p) => p?.path)
          ?.map((p, index) => {
            return new Promise<number>((res) => {
              const video = document.createElement('video');
              video.preload = 'metadata';
              video.crossOrigin = 'anonymous';
              const onLoaded = () => {
                const duration = Number.isFinite(video.duration) ? video.duration : 0;
                console.debug(`[IG checkValidity][video #${index}] loadedmetadata; duration:`, duration);
                cleanup();
                res(duration);
              };
              const onError = (e: Event) => {
                console.error(`[IG checkValidity][video #${index}] ❌ error loading metadata`, { src: p, e });
                cleanup();
                res(0); // fallback non bloccante
              };
              const cleanup = () => {
                video.removeEventListener('loadedmetadata', onLoaded);
                video.removeEventListener('error', onError);
                video.src = '';
                video.load();
              };
              console.debug(`[IG checkValidity][video #${index}] requesting metadata for:`, p);
              video.addEventListener('loadedmetadata', onLoaded);
              video.addEventListener('error', onError);
              video.src = typeof p === 'string' ? encodeURI(p) : '';
            });
          }) ?? []
      );

      console.timeEnd('[IG checkValidity] video-metadata');
      console.info('[IG checkValidity] video durations (s):', checkVideosLength);

      for (const video of checkVideosLength) {
        if (video > 60 && settings?.post_type === 'story') {
          console.warn(`[IG checkValidity] ❌ Story video too long: ${video.toFixed(2)}s (> 60s)`);
          return 'Stories should be maximum 60 seconds';
        }
        if (video > 180 && settings?.post_type === 'post') {
          console.warn(`[IG checkValidity] ❌ Reel too long: ${video.toFixed(2)}s (> 180s)`);
          return 'Reel should be maximum 180 seconds';
        }
      }

      console.info('[IG checkValidity] ✅ all checks passed');
      return true;
    } catch (err) {
      console.error('[IG checkValidity] ❌ unexpected error:', err);
      return 'Unexpected error while validating Instagram post';
    } finally {
      console.timeEnd('[IG checkValidity] total');
      console.groupEnd();
    }
  },

  maximumCharacters: 2200,
  comments: 'no-media',
});
``
