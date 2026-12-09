import React from 'react';
import type { UserDTO } from '../../../shared/types';
import { cn } from '../../lib/utils';

const ORGANIC_GRADIENTS = [
  'linear-gradient(135deg, #2d6a4f 0%, #52b788 100%)',
  'linear-gradient(135deg, #1d4e89 0%, #4ea8de 100%)',
  'linear-gradient(135deg, #7f4f24 0%, #c68b59 100%)',
  'linear-gradient(135deg, #723d46 0%, #c97b84 100%)',
  'linear-gradient(135deg, #3b5249 0%, #7ea172 100%)',
  'linear-gradient(135deg, #4a4e69 0%, #9a8c98 100%)',
];

function getInitials(fullName: string, username: string): string {
  const parts = (fullName || username || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

function getOrganicGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ORGANIC_GRADIENTS[hash % ORGANIC_GRADIENTS.length];
}

export const UserAvatar: React.FC<{
  user: Pick<UserDTO, 'fullName' | 'username' | 'avatarData'>;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ user, size = 'sm', className }) => {
  const sizeClass =
    size === 'lg'
      ? 'h-16 w-16 text-lg rounded-2xl'
      : size === 'md'
        ? 'h-10 w-10 text-sm rounded-xl'
        : 'h-8 w-8 text-xs rounded-lg';

  if (user.avatarData) {
    return (
      <img
        src={user.avatarData}
        alt={user.fullName}
        className={cn(
          'shrink-0 object-cover ring-1 ring-[var(--border-default)]',
          sizeClass,
          className
        )}
      />
    );
  }

  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center font-bold text-white shadow-sm select-none',
        sizeClass,
        className
      )}
      style={{ background: getOrganicGradient(user.username || user.fullName) }}
      aria-hidden="true"
    >
      {getInitials(user.fullName, user.username)}
    </span>
  );
};
