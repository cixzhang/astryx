# Adds the two test bundles and their scheme to the generated project.
require 'xcodeproj'
project_path, sources = ARGV
project = Xcodeproj::Project.open(project_path)
app = project.targets.find { |target| target.name == 'RnCiShell' }
group = project.new_group('DeviceCheck', sources)
shared = group.new_file(File.join(sources, 'Record.swift'))
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
{'SliderAccessibilityTests' => :unit_test_bundle, 'SliderTouchTests' => :ui_test_bundle}.each do |name, type|
  target = project.new_target(type, name, :ios, '16.0', nil, :swift)
  target.add_file_references([shared, group.new_file(File.join(sources, "#{name}.swift"))])
  target.add_dependency(app)
  target.build_configurations.each do |config|
    config.build_settings.merge!(
      'PRODUCT_NAME' => name, 'PRODUCT_BUNDLE_IDENTIFIER' => "com.example.rncishell.#{name}",
      'GENERATE_INFOPLIST_FILE' => 'YES', 'SWIFT_VERSION' => '5.0', 'CODE_SIGN_IDENTITY' => '-',
      'IPHONEOS_DEPLOYMENT_TARGET' => '16.0', 'TARGETED_DEVICE_FAMILY' => '1'
    )
    if type == :ui_test_bundle
      config.build_settings['TEST_TARGET_NAME'] = 'RnCiShell'
    else
      config.build_settings['TEST_HOST'] = '$(BUILT_PRODUCTS_DIR)/RnCiShell.app/RnCiShell'
    end
  end
  scheme.add_test_target(target)
end
scheme.test_action.build_configuration = 'Release'
scheme.launch_action.build_configuration = 'Release'
project.save
scheme.save_as(project_path, 'SliderDevice', true)
