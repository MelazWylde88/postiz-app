'use client';

import { FC } from 'react';
import { Select } from '@gitroom/react/form/select';
import { Input } from '@gitroom/react/form/input';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { FacebookDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/facebook.dto';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { PostComment, withProvider } from '@gitroom/frontend/components/new-launch/providers/high.order.provider';
import { FacebookPreview } from '@gitroom/frontend/components/new-launch/providers/facebook/facebook.preview';

const facebookPostType = [
  { value: 'post', label: 'Post' },
  { value: 'story', label: 'Story' },
];

const FacebookSettings: FC<{ values?: any }> = (props) => {
  const t = useT();
  const { watch, register } = useSettings();
  const postCurrentType = watch('post_type');

  return (
    <>
      <Select
        label="Post Type"
        {...register('post_type', { value: 'post' })}
      >
        <option value="">{t('select_post_type', 'Select Post Type...')}</option>
        {facebookPostType.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </Select>

      {postCurrentType === 'post' && (
        <Input
          label={'Embedded URL (only for text Post)'}
          {...register('url')}
          className="mt-2"
        />
      )}

      {postCurrentType !== 'post' && (
        <div className="text-sm text-gray-500 mt-2">{/* future notes for Story */}</div>
      )}
    </>
  );
};

export default withProvider<FacebookDto>({
  postComment: PostComment.COMMENT,
  minimumCharacters: [],
  SettingsComponent: FacebookSettings,
  CustomPreviewComponent: FacebookPreview,
  dto: FacebookDto,
  checkValidity: async ([firstPost, ...otherPosts] = [], settings) => {
    console.groupCollapsed('[FB checkValidity] Start');
    console.log('Settings:', settings);
    console.log('FirstPost:', firstPost);
    console.log('OtherPosts:', otherPosts);

    if (!firstPost?.length) {
      console.error('[FB checkValidity] ❌ No media found in firstPost');
      return 'Should have at least one media';
    }

    if ((firstPost?.length ?? 0) > 1 && settings?.post_type === 'story') {
      console.error('[FB checkValidity] ❌ More than one media for Story');
      return 'Stories can only have one media';
    }

    // Controllo durata video
    const checkVideosLength = await Promise.all(
      firstPost
        ?.filter((f) => f?.path?.includes?.('mp4'))
        ?.map((p, idx) => {
          console.log(`[FB checkValidity] Loading video ${idx}:`, p.path);
          return new Promise<number>((res) => {
            const video = document.createElement('video');
            video.preload = 'metadata';
            video.src = p.path;

            video.addEventListener('loadedmetadata', () => {
              console.log(`[FB checkValidity] Video ${idx} loaded: duration`, video.duration);
              res(video.duration);
            });

            video.addEventListener('error', (e) => {
              console.error(`[FB checkValidity] Video ${idx} failed to load:`, e);
              res(0);
            });
          });
        }) ?? []
    );

    console.log('[FB checkValidity] Video durations:', checkVideosLength);

    for (let i = 0; i < checkVideosLength.length; i++) {
      const video = checkVideosLength[i];
      if (video === 0) {
        console.warn(`[FB checkValidity] Video ${i} has 0 duration, possible load error`);
      }
      if (video > 60 && settings?.post_type === 'story') {
        console.error(`[FB checkValidity] ❌ Story video too long (${video}s)`);
        return 'Stories should be maximum 60 seconds';
      }
      if (video > 180 && settings?.post_type === 'post') {
        console.error(`[FB checkValidity] ❌ Post video too long (${video}s)`);
        return 'Post videos should be maximum 180 seconds';
      }
    }

    // Controllo URL per post di tipo "post"
    if (settings?.post_type === 'post' && firstPost?.[0]?.url === '') {
      console.warn('[FB checkValidity] ⚠️ Post type is "post" but Embedded URL is empty');
    }

    // Controllo extra sugli altri post
    if (otherPosts?.length > 0) {
      console.log('[FB checkValidity] Checking otherPosts:', otherPosts);
      otherPosts.forEach((p, idx) => console.log(`OtherPost[${idx}]:`, p));
    }

    console.groupEnd();
    return true;
  },
  maximumCharacters: 63206,
  comments: 'no-media',
});
