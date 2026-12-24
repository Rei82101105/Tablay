"""Exercise the unpacked extension in a temporary Chrome profile via WebDriver BiDi."""
from selenium import webdriver
from selenium.webdriver.support.ui import WebDriverWait
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / 'dist'
options = webdriver.ChromeOptions()
options.add_argument('--headless=new')
options.enable_bidi = True
options.enable_webextensions = True

with webdriver.Chrome(options=options) as d:
    d.set_page_load_timeout(12)
    d.webextension.install(path=str(dist/'chrome'))
    d.get('chrome://newtab/')
    WebDriverWait(d,6).until(lambda dr: dr.find_elements('id','q'))
    assert 'Tablay' in d.find_element('id','settings').get_attribute('aria-label')
    assert d.find_element('id','q').is_displayed()
    d.find_element('id','clock').click()
    WebDriverWait(d,4).until(lambda dr:dr.find_elements('css selector','.launch'))
    print('Chrome', d.capabilities['browserVersion'], 'new tab and shortcuts passed')
