/**
 * 天气查询与穿衣/带伞主动提醒服务
 * 在线源：Open-Meteo（免费免 API Key）
 * 离线/断网兜底：支持用户手动切换晴 / 有雨 / 降温状态
 */

const RAIN_WEATHER_CODES = new Set([
  51, 53, 55, 56, 57,
  61, 63, 65, 66, 67,
  80, 81, 82, 95, 96, 99
]);

const WEATHER_CODE_MAP = {
  0: { icon: '☀️', label: '晴朗' },
  1: { icon: '🌤️', label: '大部晴朗' },
  2: { icon: '⛅', label: '多云' },
  3: { icon: '☁️', label: '阴天' },
  45: { icon: '🌫️', label: '有雾' },
  48: { icon: '🌫️', label: '冻雾' },
  51: { icon: '🌦️', label: '毛毛雨' },
  53: { icon: '🌦️', label: '小雨' },
  55: { icon: '🌧️', label: '中度毛毛雨' },
  61: { icon: '🌧️', label: '小雨' },
  63: { icon: '🌧️', label: '中雨' },
  65: { icon: '🌧️', label: '大雨' },
  71: { icon: '🌨️', label: '小雪' },
  73: { icon: '🌨️', label: '中雪' },
  75: { icon: '❄️', label: '大雪' },
  80: { icon: '🌦️', label: '阵雨' },
  81: { icon: '🌧️', label: '较强阵雨' },
  82: { icon: '⛈️', label: '暴雨' },
  95: { icon: '⛈️', label: '雷阵雨' },
  96: { icon: '⛈️', label: '雷雨冰雹' },
  99: { icon: '⛈️', label: '强雷暴' }
};

/**
 * 纯函数：根据天气数据生成带伞、添衣建议
 */
export function analyzeWeatherAdvice(weatherData) {
  if (!weatherData) return null;
  const code = Number(weatherData.weatherCode ?? 0);
  const rainProb = Math.max(0, Math.min(100, Math.round(Number(weatherData.rainProb ?? 0))));
  const tempNow = Math.round(Number(weatherData.tempNow ?? 0));
  const tempMin = Math.round(Number(weatherData.tempMin ?? tempNow));
  const tempMax = Math.round(Number(weatherData.tempMax ?? tempNow));
  const tempDiff = Math.max(0, tempMax - tempMin);
  const meta = WEATHER_CODE_MAP[code] || { icon: '🌤️', label: '多云' };

  const needsUmbrella = rainProb >= 40 || RAIN_WEATHER_CODES.has(code);
  const needsWarmClothes = tempMin <= 10 || tempDiff >= 10;

  const adviceList = [];
  if (needsUmbrella) {
    adviceList.push(
      weatherData.isManual
        ? '当前为雨天模式，出门记得带伞'
        : `降水概率 ${rainProb}%，建议带伞`
    );
  }
  if (needsWarmClothes) {
    if (tempMin <= 10) {
      adviceList.push(`最低 ${tempMin}℃，注意保暖添衣`);
    } else {
      adviceList.push(`昼夜温差 ${tempDiff}℃，建议备件外套`);
    }
  }
  if (adviceList.length === 0) {
    adviceList.push('天气舒适，适合正常出行');
  }

  return {
    city: weatherData.city || '合肥',
    icon: meta.icon,
    summary: meta.label,
    tempNow,
    tempMin,
    tempMax,
    rainProb,
    needsUmbrella,
    needsWarmClothes,
    adviceList,
    isManual: Boolean(weatherData.isManual),
    updatedAt: weatherData.updatedAt || ''
  };
}

/**
 * 离线/手动模式快速构造天气数据
 */
export function buildManualWeather(mode, cityName = '合肥') {
  const updatedAt = new Date().toISOString();
  if (mode === 'rain') {
    return {
      city: cityName,
      tempNow: 16,
      tempMin: 13,
      tempMax: 19,
      rainProb: 80,
      weatherCode: 63,
      windSpeed: 12,
      isManual: true,
      updatedAt
    };
  }
  if (mode === 'cold') {
    return {
      city: cityName,
      tempNow: 8,
      tempMin: 4,
      tempMax: 15,
      rainProb: 10,
      weatherCode: 2,
      windSpeed: 18,
      isManual: true,
      updatedAt
    };
  }
  return {
    city: cityName,
    tempNow: 22,
    tempMin: 16,
    tempMax: 24,
    rainProb: 5,
    weatherCode: 0,
    windSpeed: 6,
    isManual: true,
    updatedAt
  };
}

/**
 * 请求 Open-Meteo 实时与当日预报（免费免 Key）
 */
export async function fetchWeatherByCoords(lat, lon, cityName = '当前位置') {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`天气服务响应异常（HTTP ${response.status}）`);
  }
  const data = await response.json();
  const current = data?.current || {};
  const daily = data?.daily || {};

  return {
    city: cityName,
    tempNow: Number(current.temperature_2m ?? 20),
    tempMin: Number(daily.temperature_2m_min?.[0] ?? current.temperature_2m ?? 16),
    tempMax: Number(daily.temperature_2m_max?.[0] ?? current.temperature_2m ?? 24),
    rainProb: Number(daily.precipitation_probability_max?.[0] ?? 0),
    weatherCode: Number(current.weather_code ?? 0),
    windSpeed: Number(current.wind_speed_10m ?? 0),
    isManual: false,
    updatedAt: new Date().toISOString()
  };
}

/**
 * 搜索城市经纬度（Open-Meteo Geocoding API）
 */
export async function searchCityCoords(query) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=5&language=zh&format=json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`城市搜索失败（HTTP ${response.status}）`);
  }
  const data = await response.json();
  return (data?.results || []).map((item) => ({
    name: item.name,
    admin1: item.admin1 || '',
    country: item.country || '',
    lat: item.latitude,
    lon: item.longitude
  }));
}
