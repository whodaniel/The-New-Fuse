import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Toaster as SonnerToaster } from 'sonner';
import ErrorBoundary from './components/core/ErrorBoundary';
import PerformanceMonitor, {
  usePerformanceMonitor,
} from './components/performance/PerformanceMonitor';
import { RouteProvider } from './components/route-context';
import { LayoutProvider } from './contexts/LayoutContext';
import { ThemeProvider } from './providers/ThemeProvider';

import { ShortcutsHelp } from './components/layout/ShortcutsHelp';
import { AuthProvider } from './hooks/useAuth';
import SubdomainRouter from './routers/SubdomainRouter';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        const message = String((error as Error)?.message || '');
        if (message.includes('429') || message.toLowerCase().includes('rate limit')) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

const AppContent: React.FC = () => {
  const { showMonitor } = usePerformanceMonitor();

  return (
    <>
      <SubdomainRouter />
      <ShortcutsHelp />
      <SonnerToaster theme="dark" position="top-right" richColors closeButton />
      {showMonitor && <PerformanceMonitor position="bottom-right" compact={true} />}
    </>
  );
};

export function App() {
  // Performance monitoring in development
  React.useEffect(() => {
    // DEV-gated boot banner. Was `if (DEV || PROD)` which is always true —
    // these 8 console.* calls fired in production too. Gate on DEV only.
    if (!import.meta.env.DEV) return;
    console.log('[App] App mounting...');
    console.log('🚀 Performance-optimized The New Fuse App starting...');
    console.log('📊 Bundle analysis: Run "pnpm build:analyze" to view detailed bundle analysis');
    console.log('🎯 Performance monitor: Press Ctrl+Shift+P to toggle performance monitor');

    // Log initial performance metrics
    setTimeout(() => {
      console.log('📈 Initial Performance Report:');
      console.log(
        '- Memory usage:',
        (performance as any).memory?.usedJSHeapSize
          ? `${((performance as any).memory.usedJSHeapSize / 1024 / 1024).toFixed(1)}MB`
          : 'N/A'
      );
      console.log(
        '- Navigation timing:',
        (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.loadEventEnd
          ? `${((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).loadEventEnd / 1000).toFixed(2)}s`
          : 'N/A'
      );
    }, 2000);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <LayoutProvider>
            <RouteProvider>
              <ErrorBoundary>
                <AppContent />
              </ErrorBoundary>
            </RouteProvider>
          </LayoutProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
