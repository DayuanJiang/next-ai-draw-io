"use client"

import { Input } from "@/components/ui/input"
import { useDictionary } from "@/hooks/use-dictionary"
import { useSettingsStore } from "@/stores/settings-store"

export function DrawGenSettings() {
    const dict = useDictionary()
    const t = dict.drawgen
    const settings = useSettingsStore()

    return (
        <section className="mt-6 border-t border-border pt-6">
            <div className="space-y-1">
                <h3 className="text-[13px] font-medium text-foreground">
                    {t.title}
                </h3>
                <p className="max-w-[40em] text-xs text-muted-foreground">
                    {t.description}
                </p>
            </div>
            <div className="mt-4 grid gap-4">
                <label className="grid gap-1.5 text-xs font-medium text-foreground">
                    {t.apiKey}
                    <Input
                        type="password"
                        value={settings.imageApiKey}
                        onChange={(e) =>
                            settings.setImageApiKey(e.target.value)
                        }
                        placeholder={t.apiKeyPlaceholder}
                        autoComplete="off"
                        className="h-9"
                        data-testid="drawgen-api-key"
                    />
                </label>
                <label className="grid gap-1.5 text-xs font-medium text-foreground">
                    {t.baseUrl}
                    <Input
                        value={settings.imageBaseUrl}
                        onChange={(e) =>
                            settings.setImageBaseUrl(e.target.value)
                        }
                        placeholder="https://api.openai.com/v1"
                        autoComplete="off"
                        className="h-9"
                        data-testid="drawgen-base-url"
                    />
                </label>
                <label className="grid gap-1.5 text-xs font-medium text-foreground">
                    {t.model}
                    <Input
                        value={settings.imageModel}
                        onChange={(e) => settings.setImageModel(e.target.value)}
                        placeholder="gpt-image-1"
                        autoComplete="off"
                        className="h-9"
                        data-testid="drawgen-model"
                    />
                </label>
            </div>
        </section>
    )
}
