// @ts-nocheck
import { AgentGrantList } from '@/components/ApiKeyManagement/AgentGrantList';
import { ProviderApiKeyList } from '@/components/ApiKeyManagement/ProviderApiKeyList';
import { LocalRelaySettings } from '@/components/ai/LocalRelaySettings';
import Switch, {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { getProvidersByCategory } from '@/data/llmProviders';
import { Key, Shield, Webhook } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

// Personal access tokens and webhooks have no backend endpoints yet
// (GET/POST /api/tokens and /api/v1/webhooks/* return 404). Their sections
// render an explicit not-available state instead of calling the API and
// surfacing raw fetch errors. Provider API keys (/api/provider-keys) and
// agent grants (/api/agent-grants) do exist and stay fully functional.
function NotAvailableYet({ feature }: { feature: string }) {
  return (
    <div className="rounded-md border border-dashed p-4">
      <p className="text-sm font-medium">{feature} aren't available yet.</p>
      <p className="text-sm text-muted-foreground mt-1">
        This part of TNF is still being built. When it launches, you'll be able to manage it here —
        no setup is needed from you in the meantime.
      </p>
    </div>
  );
}

export default function API() {
  const [showAdvancedProviders, setShowAdvancedProviders] = useState(false);
  const [activeProviderTab, setActiveProviderTab] = useState('');

  const providerGroups = useMemo(
    () => getProvidersByCategory(showAdvancedProviders),
    [showAdvancedProviders]
  );

  useEffect(() => {
    if (providerGroups.length === 0) return;
    if (
      !activeProviderTab ||
      !providerGroups.some((group) => group.category === activeProviderTab)
    ) {
      setActiveProviderTab(providerGroups[0].category);
    }
  }, [providerGroups, activeProviderTab]);

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      <div>
        <h3 className="text-2xl font-bold tracking-tight mb-2">API & Integrations</h3>
        <p className="text-muted-foreground">
          Manage your API keys for AI providers and external services.
        </p>
      </div>

      <Alert
        variant="default"
        className="bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800"
      >
        <Shield className="h-4 w-4 text-blue-600 dark:text-blue-400" />
        <AlertTitle className="text-blue-800 dark:text-blue-300">Security Note</AlertTitle>
        <AlertDescription className="text-blue-700 dark:text-blue-400">
          Your API keys are encrypted at rest. We never share your keys with third parties except
          the respective providers when making requests on your behalf.
        </AlertDescription>
      </Alert>

      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">LLM Provider Catalog</CardTitle>
            <CardDescription>
              Pick the providers you want to connect. We surface recommended options first, with
              enterprise and experimental providers available on demand.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 rounded-md border bg-muted/30 p-4">
              <div>
                <p className="text-sm font-semibold">Show Advanced Providers</p>
                <p className="text-xs text-muted-foreground">
                  Enable enterprise, local, and experimental endpoints.
                </p>
              </div>
              <Switch checked={showAdvancedProviders} onCheckedChange={setShowAdvancedProviders} />
            </div>

            {providerGroups.length === 0 ? (
              <p className="text-sm text-muted-foreground">No providers available.</p>
            ) : (
              <Tabs value={activeProviderTab} onValueChange={setActiveProviderTab}>
                <TabsList className="flex flex-wrap">
                  {providerGroups.map((group) => (
                    <TabsTrigger key={group.category} value={group.category}>
                      {group.category}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {providerGroups.map((group) => (
                  <TabsContent key={group.category} value={group.category} className="mt-4">
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {group.providers.map((provider) => (
                        <div
                          key={provider.id}
                          className="rounded-lg border bg-background/80 p-4 shadow-none"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h4 className="text-sm font-semibold">{provider.name}</h4>
                              <p className="text-xs text-muted-foreground">
                                {provider.description}
                              </p>
                            </div>
                            {provider.requiresGateway && (
                              <Badge variant="secondary" className="text-[10px]">
                                Gateway
                              </Badge>
                            )}
                          </div>
                          {provider.exampleModels?.length ? (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {provider.exampleModels.map((model) => (
                                <Badge key={model} variant="outline" className="text-[10px]">
                                  {model}
                                </Badge>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </CardContent>
        </Card>

        {/* Provider API Keys - Self-contained Card */}
        <ProviderApiKeyList />
        <LocalRelaySettings />
        <AgentGrantList />

        {/* Personal Access Tokens */}
        <Card>
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-2">
              <Key className="w-5 h-5" />
              Personal Access Tokens
            </CardTitle>
            <CardDescription>
              Create tokens to authenticate with the Fuse API programmatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <NotAvailableYet feature="Personal access tokens" />
          </CardContent>
        </Card>

        {/* Webhooks */}
        <Card>
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-2">
              <Webhook className="w-5 h-5" />
              Webhooks
            </CardTitle>
            <CardDescription>
              Configure webhooks to receive real-time updates about workspace events.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <NotAvailableYet feature="Webhooks" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
