// Throwaway test app for the Slider device check. The scene comes from the launch: iOS's `scene` default (a launch
// argument, or set in process), Android's launch URL (slider://<scene>).
import React from 'react';
import {I18nManager, Linking, Platform, Settings, Text, View} from 'react-native';
import {AstryxProvider, Slider, iosDefaultTheme} from '@astryxdesign/react-native';

type Pair = [number, number];

function Log({value, changes, ends}: {value: unknown; changes: unknown[]; ends: unknown[]}) {
  const last = (calls: unknown[]) => (calls.length > 0 ? JSON.stringify(calls[calls.length - 1]) : '-');
  const line = `V=${JSON.stringify(value)} C=${changes.length}:${last(changes)} E=${ends.length}:${last(ends)} RTL=${I18nManager.isRTL ? 1 : 0}`;
  return (
    <View testID="log" accessible accessibilityLabel={line}>
      <Text style={{fontSize: 14, color: '#c00', backgroundColor: '#fff'}}>{line}</Text>
    </View>
  );
}

function RangeScene({scene}: {scene: string}) {
  const [value, setValue] = React.useState<Pair>([20, 60]);
  const [changes, setChanges] = React.useState<Pair[]>([]);
  const [ends, setEnds] = React.useState<Pair[]>([]);
  return (
    <>
      <Log value={value} changes={changes} ends={ends} />
      <Slider
        id="s"
        label="Price"
        value={value}
        minStepsBetweenThumbs={5}
        orientation={scene === 'vertical' ? 'vertical' : 'horizontal'}
        onChange={next => {
          setChanges(calls => [...calls, next]);
          if (scene === 'clamp') {
            setValue([Math.max(next[0], 10), next[1]]);
          } else if (scene !== 'reject') {
            setValue(next);
          }
        }}
        onChangeEnd={next => setEnds(calls => [...calls, next])}
      />
    </>
  );
}

function LateScene() {
  const [value, setValue] = React.useState(30);
  const [changes, setChanges] = React.useState<number[]>([]);
  const [ends, setEnds] = React.useState<number[]>([]);
  return (
    <AstryxProvider theme={iosDefaultTheme}>
      <Log value={value} changes={changes} ends={ends} />
      <Slider
        id="late"
        label="Volume"
        value={value}
        onChange={next => {
          setChanges(calls => [...calls, next]);
          setTimeout(() => setValue(next), 500);
        }}
        onChangeEnd={next => setEnds(calls => [...calls, next])}
      />
    </AstryxProvider>
  );
}

const iosScene = () => String(Settings.get('scene') ?? 'range');

export default function App(): React.JSX.Element | null {
  const [scene, setScene] = React.useState<string | null>(Platform.OS === 'ios' ? iosScene : null);
  React.useEffect(() => {
    if (Platform.OS === 'ios') {
      const watch = Settings.watchKeys('scene', () => setScene(iosScene()));
      return () => Settings.clearWatch(watch);
    }
    Linking.getInitialURL().then(url => {
      const next = url?.split('://')[1] ?? 'range';
      if (next === 'force-rtl' || next === 'force-ltr') {
        I18nManager.forceRTL(next === 'force-rtl');
      }
      setScene(next);
    });
    return undefined;
  }, []);
  if (scene === null) {
    return null;
  }
  return (
    <View style={{flex: 1, paddingTop: 120, paddingHorizontal: 40, gap: 40, backgroundColor: '#fff'}}>
      {scene === 'late' ? <LateScene key={scene} /> : <RangeScene key={scene} scene={scene} />}
    </View>
  );
}
