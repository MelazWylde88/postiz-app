import { Type } from 'class-transformer';
import {
  IsArray,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  ValidateNested,
  IsUrl,
  ValidateIf,
} from 'class-validator';

export class Collaborators {
  @IsDefined()
  @IsString()
  label: string;
}

export class FacebookDto {
  @IsIn(['post', 'story'])
  @IsDefined()
  post_type: 'post' | 'story';

  // Valida 'url' solo quando:
  // - il post è di tipo 'post'
  // - ed è effettivamente valorizzato (stringa non vuota)
  @ValidateIf((o) => o.post_type === 'post' && typeof o.url === 'string' && o.url.trim().length > 0)
  @IsUrl()
  @IsOptional()
  url?: string;

  @Type(() => Collaborators)
  @ValidateNested({ each: true })
  @IsArray()
  @IsOptional()
  collaborators?: Collaborators[];

  @IsOptional()
  @IsString()
  thumbnailTimestamp?: string;
}
