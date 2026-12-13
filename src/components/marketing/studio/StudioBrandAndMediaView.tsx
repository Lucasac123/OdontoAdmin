import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Images,
  Link2,
  Loader2,
  Mic,
  Palette,
  Play,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioClinicMediaItem,
} from '../../../types/marketingStudio';
import { StudioBrandKitView } from './StudioBrandKitView';
import { StudioMediaLibraryView } from './StudioMediaLibraryView';
import { StudioConnectionsView } from './StudioConnectionsView';

interface StudioBrandAndMediaViewProps {
  brandKit: StudioBrandKit;
  clinicProfile: ClinicProfile;
  clinicMedia: StudioClinicMediaItem[];
  autoUseClinicMedia: boolean;
  isSavingBrandKit: boolean;
  onToggleAutoUseClinicMedia: (enabled: boolean) => void;
  onSaveBrandKit: (next: StudioBrandKit, applyToCurrent?: boolean) => Promise<void>;
  onApplyToCurrentAndEdit: (next: StudioBrandKit) => Promise<void>;
  onAddClinicMedia: (item: StudioClinicMediaItem) => Promise<void>;
  onUpdateClinicMedia: (
    id: string,
    patch: Partial<
      Pick<
        StudioClinicMediaItem,
        'title' | 'category' | 'description' | 'tags' | 'autoUseInAI'
      >
    >
  ) => Promise<void>;
  onDeleteClinicMedia: (id: string) => Promise<void>;
  onUseMediaInActiveScene: (mediaId: string) => void;
  onConnectionsUpdated?: (status: {
    instagramReady: boolean;
    fishAudioReady: boolean;
  }) => void;
  onFeedback: (banner: {
    type: 'success' | 'error' | 'info';
    text: string;
  }) => void;
}

export const StudioBrandAndMediaView: React.FC<
  StudioBrandAndMediaViewProps
> = ({
  brandKit,
  clinicProfile,
  clinicMedia,
  autoUseClinicMedia,
  isSavingBrandKit,
  onToggleAutoUseClinicMedia,
  onSaveBrandKit,
  onApplyToCurrentAndEdit,
  onAddClinicMedia,
  onUpdateClinicMedia,
  onDeleteClinicMedia,
  onUseMediaInActiveScene,
  onConnectionsUpdated,
  onFeedback,
}) => {
  const [section, setSection] = useState<'media' | 'brand' | 'connections'>('media');

  return (
    <div className="space-y-5">
      <MarketingSegmentedSwitch
        variant="segmented"
        mobileGrid2
        ariaLabel="Seções de Marca e mídia"
        value={section}
        onChange={setSection}
        options={[
          {
            id: 'media',
            label: 'Mídia da clínica',
            icon: Images,
            badge: clinicMedia.length,
          },
          { id: 'brand', label: 'Identidade visual', icon: Palette },
          { id: 'connections', label: 'Conexões', icon: Link2 },
        ]}
      />

      {section === 'media' && (
        <StudioMediaLibraryView
          clinicMedia={clinicMedia}
          autoUseClinicMedia={autoUseClinicMedia}
          onToggleAutoUseClinicMedia={onToggleAutoUseClinicMedia}
          onAddClinicMedia={onAddClinicMedia}
          onUpdateClinicMedia={onUpdateClinicMedia}
          onDeleteClinicMedia={onDeleteClinicMedia}
          onUseMediaInActiveScene={onUseMediaInActiveScene}
          clinicProfile={clinicProfile}
          photoDirection={brandKit.photoDirection}
        />
      )}

      {section === 'brand' && (
        <StudioBrandKitView
          brandKit={brandKit}
          clinicProfile={clinicProfile}
          isSaving={isSavingBrandKit}
          onSaveBrandKit={onSaveBrandKit}
          onApplyToCurrentAndEdit={onApplyToCurrentAndEdit}
        />
      )}

      {section === 'connections' && (
        <StudioConnectionsView onConnectionsUpdated={onConnectionsUpdated} />
      )}
    </div>
  );
};
