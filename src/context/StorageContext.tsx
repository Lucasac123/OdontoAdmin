import React, { createContext, useContext, useState, ReactNode } from 'react';

type StorageLocation = 'local' | 'firebase';

interface StorageContextType {
  storageLocation: StorageLocation;
  setStorageLocation: (location: StorageLocation) => void;
}

const StorageContext = createContext<StorageContextType | undefined>(undefined);

export const StorageProvider = ({ children }: { children: ReactNode }) => {
  const [storageLocation, setStorageLocationState] = useState<StorageLocation>(() => {
    const saved = localStorage.getItem('odonto_storage_location');
    if (saved === 'local') return 'local';
    if (saved === 'drive') {
      localStorage.setItem('odonto_storage_location', 'firebase');
      localStorage.removeItem('gdrive_app_folder_id');
    }
    return 'firebase';
  });

  const setStorageLocation = (location: StorageLocation) => {
    localStorage.setItem('odonto_storage_location', location);
    setStorageLocationState(location);
  };

  return (
    <StorageContext.Provider value={{ storageLocation, setStorageLocation }}>
      {children}
    </StorageContext.Provider>
  );
};

export const useStorage = () => {
  const context = useContext(StorageContext);
  if (!context) {
    throw new Error('useStorage must be used within a StorageProvider');
  }
  return context;
};
