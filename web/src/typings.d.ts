import '@tanstack/react-table';
import 'axios';
declare module 'lodash';

declare global {
  type Nullable<T> = T | null;
}

declare module '@tanstack/react-table' {
  interface ColumnMeta {
    headerClassName?: string;
    headerCellClassName?: string;
    cellClassName?: string;
  }
}

declare module 'axios' {
  export interface AxiosRequestConfig {
    skipToken?: boolean;
    skipRagflowResponseHandling?: boolean;
  }

  export interface InternalAxiosRequestConfig {
    skipToken?: boolean;
    skipRagflowResponseHandling?: boolean;
  }
}
