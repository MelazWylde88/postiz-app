import {
  AnalyticsData,
  AuthTokenDetails,
  PostDetails,
  PostResponse,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import dayjs from 'dayjs';
import { SocialAbstract } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { FacebookDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/facebook.dto';
// import { DribbbleDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/dribbble.dto'; // <- opzionale: rimuovi se inutilizzato
// import { Integration } from '@prisma/client'; // <- opzionale: rimuovi se inutilizzato

export class FacebookProvider extends SocialAbstract implements SocialProvider {
  identifier = 'facebook';
  name = 'Facebook Page';
  isBetweenSteps = true;
  scopes = [
    'pages_show_list',
    'business_management',
    'pages_manage_posts',
    'pages_manage_engagement',
    'pages_read_engagement',
    'read_insights',
  ];
  override maxConcurrentJob = 5; // Facebook has reasonable rate limits
  editor = 'normal' as const;

  maxLength() {
    return 63206;
  }

  dto = FacebookDto;

  override handleErrors(body: string):
    | {
        type: 'refresh-token' | 'bad-body';
        value: string;
      }
    | undefined {
    // Access token validation errors - require re-authentication
    if (body.indexOf('Error validating access token') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Please re-authenticate your Facebook account',
      };
    }

    if (body.indexOf('490') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Access token expired, please re-authenticate',
      };
    }

    if (body.indexOf('REVOKED_ACCESS_TOKEN') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Access token has been revoked, please re-authenticate',
      };
    }

    if (body.indexOf('1366046') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Photos should be smaller than 4 MB and saved as JPG, PNG',
      };
    }

    if (body.indexOf('1390008') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'You are posting too fast, please slow down',
      };
    }

    // Content policy violations
    if (body.indexOf('1346003') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Content flagged as abusive by Facebook',
      };
    }

    if (body.indexOf('1404006') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          "We couldn't post your comment, A security check in facebook required to proceed.",
      };
    }

    if (body.indexOf('1404102') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Content violates Facebook Community Standards',
      };
    }

    // Permission errors
    if (body.indexOf('1404078') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Page publishing authorization required, please re-authenticate',
      };
    }

    if (body.indexOf('1609008') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Cannot post Facebook.com links',
      };
    }

    // Parameter validation errors
    if (body.indexOf('2061006') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid URL format in post content',
      };
    }

    if (body.indexOf('1349125') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid content format',
      };
    }

    if (body.indexOf('Name parameter too long') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Post content is too long',
      };
    }

    // Service errors - checking specific subcodes first
    if (body.indexOf('1363047') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Facebook service temporarily unavailable',
      };
    }

    if (body.indexOf('1609010') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Facebook service temporarily unavailable',
      };
    }

    return undefined;
  }

  async refreshToken(refresh_token: string): Promise<AuthTokenDetails> {
    return {
      refreshToken: '',
      expiresIn: 0,
      accessToken: '',
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }

  async generateAuthUrl() {
    const state = makeId(6);
    return {
      url:
        'https://www.facebook.com/v20.0/dialog/oauth' +
        `?client_id=${process.env.FACEBOOK_APP_ID}` +
        `&redirect_uri=${encodeURIComponent(
          `${process.env.FRONTEND_URL}/integrations/social/facebook`
        )}` +
        `&state=${state}` +
        `&scope=${this.scopes.join(',')}`,
      codeVerifier: makeId(10),
      state,
    };
  }

  async reConnect(
    id: string,
    requiredId: string,
    accessToken: string
  ): Promise<Omit<AuthTokenDetails, 'refreshToken' | 'expiresIn'>> {
    const information = await this.fetchPageInformation(accessToken, {
      page: requiredId,
    });

    return {
      id: information.id,
      name: information.name,
      accessToken: information.access_token,
      picture: information.picture,
      username: information.username,
    };
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const getAccessToken = await (
      await fetch(
        'https://graph.facebook.com/v20.0/oauth/access_token' +
          `?client_id=${process.env.FACEBOOK_APP_ID}` +
          `&redirect_uri=${encodeURIComponent(
            `${process.env.FRONTEND_URL}/integrations/social/facebook${
              params.refresh ? `?refresh=${params.refresh}` : ''
            }`
          )}` +
          `&client_secret=${process.env.FACEBOOK_APP_SECRET}` +
          `&code=${params.code}`
      )
    ).json();

    const { access_token } = await (
      await fetch(
        'https://graph.facebook.com/v20.0/oauth/access_token' +
          '?grant_type=fb_exchange_token' +
          `&client_id=${process.env.FACEBOOK_APP_ID}` +
          `&client_secret=${process.env.FACEBOOK_APP_SECRET}` +
          `&fb_exchange_token=${getAccessToken.access_token}&fields=access_token,expires_in`
      )
    ).json();

    const { data } = await (
      await fetch(
        `https://graph.facebook.com/v20.0/me/permissions?access_token=${access_token}`
      )
    ).json();

    const permissions = data
      .filter((d: any) => d.status === 'granted')
      .map((p: any) => p.permission);
    this.checkScopes(this.scopes, permissions);

    const { id, name, picture } = await (
      await fetch(
        `https://graph.facebook.com/v20.0/me?fields=id,name,picture&access_token=${access_token}`
      )
    ).json();

    return {
      id,
      name,
      accessToken: access_token,
      refreshToken: access_token,
      expiresIn: dayjs().add(59, 'days').unix() - dayjs().unix(),
      picture: picture?.data?.url || '',
      username: '',
    };
  }

  async pages(accessToken: string) {
    const { data } = await (
      await fetch(
        `https://graph.facebook.com/v20.0/me/accounts?fields=id,username,name,picture.type(large)&access_token=${accessToken}`
      )
    ).json();

    return data;
  }

  async fetchPageInformation(accessToken: string, data: { page: string }) {
    const pageId = data.page;
    const {
      id,
      name,
      access_token,
      username,
      picture: {
        data: { url },
      },
    } = await (
      await fetch(
        `https://graph.facebook.com/v20.0/${pageId}?fields=username,access_token,name,picture.type(large)&access_token=${accessToken}`
      )
    ).json();

    return {
      id,
      name,
      access_token,
      picture: url,
      username,
    };
  }

  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails<FacebookDto>[]
  ): Promise<PostResponse[]> {
    const [firstPost, ...comments] = postDetails;
    const isStory = firstPost?.settings?.post_type === 'story';

    let finalId = '';
    let finalUrl = '';

    // ============================================================
    // =============== FACEBOOK STORIES (VIDEO + IMMAGINI) =========
    // ============================================================
    if (isStory) {
      const media = firstPost.media?.[0];

      if (!media) {
        throw new Error('[Facebook Stories] Exactly one media item is required');
      }
        if (!media.path.startsWith('http')) {
          throw new Error('[Facebook Stories] Media must be a public URL');
        }

      const lower = media.path.toLowerCase();
      const isVideo =
        lower.endsWith('.mp4') || lower.includes('.mp4?') || lower.includes('.mp4#');
      const isImage =
        lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') ||
        lower.includes('.jpg?') || lower.includes('.jpeg?') || lower.includes('.png?') ||
        lower.includes('.jpg#') || lower.includes('.jpeg#') || lower.includes('.png#');

      if (!isVideo && !isImage) {
        throw new Error('[Facebook Stories] Only MP4, JPG, JPEG or PNG are allowed');
      }

      // --------------------------------------------------------------------------------
      // VIDEO STORY (3-step): start -> upload via file_url (headers) -> finish
      // Riferimento: guida Ayrshare (stessa sequenza e header) [1](https://groups.google.com/g/meteor-core/c/ADpq6FZp9LE)
      // --------------------------------------------------------------------------------
      if (isVideo) {
        // 1) Initialize session
        const start = await (
          await this.fetch(
            `https://graph.facebook.com/v20.0/${id}/video_stories?upload_phase=start&access_token=${accessToken}`,
            { method: 'POST' },
            'fb_story_start'
          )
        ).json();

        const uploadUrl = start?.upload_url;
        const videoId = start?.video_id;
        if (!uploadUrl || !videoId) {
          console.error('[FB Stories] Start response (video):', start);
          throw new Error('[Facebook Stories] Failed to start video upload session');
        }

        // 2) Upload via remote URL (solo headers: Authorization + file_url)
        //    Facebook scarica il file dall’URL remoto (nessun body binario)
        const uploadResp = await fetch(uploadUrl, {
          method: 'POST',
          headers: {
            Authorization: `OAuth ${accessToken}`,
            file_url: media.path,
          } as any,
        });

        if (!uploadResp.ok) {
          const msg = await uploadResp.text().catch(() => '');
          throw new Error(`[FB Stories] Upload failed: ${uploadResp.status} ${msg}`);
        }

        // 3) Finish
        const finish = await this.fetch(
          `https://graph.facebook.com/v20.0/${id}/video_stories?upload_phase=finish&video_id=${videoId}&access_token=${accessToken}`,
          { method: 'POST' },
          'fb_story_finish'
        );

        // prima controlli che il finish sia OK
        if (!finish.ok) {
          const msg = await finish.text().catch(() => '');
          throw new Error(`[FB Stories] Finish failed: ${finish.status} ${msg}`);
        }

        // solo dopo verifichi lo stato del video
        const statusResp = await (
          await this.fetch(
            `https://graph.facebook.com/v20.0/${videoId}?fields=status&access_token=${accessToken}`,
            { method: 'GET' },
            'fb_story_status'
          )
        ).json();

        const phase = statusResp?.status?.uploading_phase?.status;

        if (phase && phase !== 'complete') {
          throw new Error(`[Facebook Stories] Video not ready (status: ${phase})`);
        }

        finalId = String(videoId);
        finalUrl = '';

        return [
          {
            id: firstPost.id,
            postId: finalId,
            releaseURL: finalUrl,
            status: 'success',
          },
        ];
      }

      // --------------------------------------------------------------------------------
      // PHOTO STORY (2-step): upload photo unpublished -> publish photo_stories
      // Riferimento: guida Ayrshare (flow foto per Stories) [1](https://groups.google.com/g/meteor-core/c/ADpq6FZp9LE)
      // --------------------------------------------------------------------------------
      // 1) Carica la foto come media non pubblicato su /photos
      const photoUpload = await (
        await this.fetch(
          `https://graph.facebook.com/v20.0/${id}/photos?access_token=${accessToken}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: media.path,
              published: false,
            }),
          },
          'fb_story_photo_upload'
        )
      ).json();

      const photoId = photoUpload?.id;
      if (!photoId) {
        console.error('[FB Stories] Photo upload response:', photoUpload);
        throw new Error('[Facebook Stories] Failed to upload photo for story');
      }

      // 2) Pubblica la foto come Story
      const publishResp = await this.fetch(
        `https://graph.facebook.com/v20.0/${id}/photo_stories?photo_id=${photoId}&access_token=${accessToken}`,
        { method: 'POST' },
        'fb_story_photo_publish'
      );

      if (!publishResp.ok) {
        const msg = await publishResp.text().catch(() => '');
        throw new Error(`[FB Stories] Photo story publish failed: ${publishResp.status} ${msg}`);
      }

      finalId = String(photoId);
      finalUrl = '';

      return [
        {
          id: firstPost.id,
          postId: finalId,
          releaseURL: finalUrl,
          status: 'success',
        },
      ];
    }

    // ============================================================
    // =============== FEED POST (VIDEO / IMMAGINI) ===============
    // ============================================================

    // VIDEO (Feed/Reel)
    if (firstPost?.media?.[0]?.path?.toLowerCase().includes('.mp4')) {
      const {
        id: videoId,
        permalink_url,
      } = await (
        await this.fetch(
          `https://graph.facebook.com/v20.0/${id}/videos?access_token=${accessToken}&fields=id,permalink_url`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              file_url: firstPost.media[0].path,
              description: firstPost.message,
              published: true,
            }),
          },
          'upload_video'
        )
      ).json();

      finalId = videoId;
      finalUrl = permalink_url || `https://www.facebook.com/reel/${videoId}`;
    } else {
      // FOTO / CAROUSEL
      const uploadPhotos = !firstPost.media?.length
        ? []
        : await Promise.all(
            firstPost.media.map(async (media) => {
              const { id: photoId } = await (
                await this.fetch(
                  `https://graph.facebook.com/v20.0/${id}/photos?access_token=${accessToken}`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      url: media.path,
                      published: false,
                    }),
                  },
                  'upload_photos'
                )
              ).json();

              return { media_fbid: photoId };
            })
          );

      const {
        id: postId,
        permalink_url,
      } = await (
        await this.fetch(
          `https://graph.facebook.com/v20.0/${id}/feed?access_token=${accessToken}&fields=id,permalink_url`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(uploadPhotos?.length ? { attached_media: uploadPhotos } : {}),
              ...(firstPost?.settings?.url ? { link: firstPost.settings.url } : {}),
              message: firstPost.message,
              published: true,
            }),
          },
          'finalize_feed'
        )
      ).json();

      finalId = postId;
      finalUrl = permalink_url;
    }

    return [
      {
        id: firstPost.id,
        postId: finalId,
        releaseURL: finalUrl,
        status: 'success',
      },
    ];
  }
} // <<<--- CHIUSURA CLASSE (mancante nella tua build)
